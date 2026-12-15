/* Tools AI — Color Adjust tool page (100% client-side) */
import { t, pick, setLang, getLang } from './i18n.js';
import * as store from './store.js';
import { renderControls } from './controls.js';
import { batch, resetBatch, renderBatchGrid, runBatch, downloadBatchZip, loadBatchFiles, revokeBatchUrls } from './batch.js';

import { decodeImage } from './image-input.js';
const $ = (sel, root = document) => root.querySelector(sel);

/* Translate the static markup and restore the saved theme. Until now every tool page
   fetched Bengali strings but only the dynamic controls were ever translated. */
function sweepI18n() {
  for (const el of document.querySelectorAll('[data-i18n]')) {
    const key = el.dataset.i18n;
    const text = t(key);
    if (text !== key) el.textContent = text;
  }
  for (const el of document.querySelectorAll('[data-i18n-aria]')) el.setAttribute('aria-label', t(el.dataset.i18nAria));
}
function bootChrome() {
  store.loadAll();
  setLang(store.getGlobal('lang') || 'en');
  document.documentElement.dataset.theme = store.getGlobal('theme') === 'dark' ? 'dark' : 'light';
  sweepI18n();
  const langBtn = $('#langBtn');
  if (langBtn) {
    langBtn.textContent = getLang() === 'bn' ? 'EN' : 'বাং';
    langBtn.addEventListener('click', () => {
      store.setGlobal('lang', getLang() === 'bn' ? 'en' : 'bn');
      location.reload();
    });
  }
  const themeBtn = $('#themeBtn');
  if (themeBtn) {
    themeBtn.addEventListener('click', () => {
      const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
      store.setGlobal('theme', next);
      document.documentElement.dataset.theme = next;
    });
  }
  store.registerSW();
}

const state = {
  registry: null,
  tool: null,
  settings: null,
  bitmap: null,
  origFile: null,
  origUrl: null,
  outBlob: null,
  outUrl: null,
  busy: false,
  batchMode: false,
};

/* ---------------------------------------------------------- ui helpers */
function toast(msg, kind) {
  const box = $('#toasts');
  const el = document.createElement('div');
  el.className = 'toast' + (kind ? ' ' : '');
  if (kind) el.classList.add(kind);
  el.textContent = msg;
  el.setAttribute('role', 'alert');
  el.setAttribute('aria-live', 'polite');
  box.appendChild(el);
  setTimeout(() => el.remove(), 3600);
}
function setStatus(key, vars) {
  const msg = t(key, vars);
  const el = document.getElementById('statusLine');
  if (el) el.textContent = msg;
  return msg;
}
/** Status line + a toast, so a change is never silent. */
function notifyStatus(key, vars) {
  toast(setStatus(key, vars), 'ok');
}
function setProgress(pct) {
  const bar = $('#progress > div');
  bar.style.width = Math.max(0, Math.min(100, pct)) + '%';
  const prog = $('#progress');
  prog.setAttribute('aria-valuenow', Math.round(Math.max(0, Math.min(100, pct))));
  prog.setAttribute('aria-label', t('a11y.progress', { pct: Math.round(pct) }));
}

/* ---------------------------------------------------------- load file */
async function loadFile(file, loadId) {
  setProgress(0);
  setStatus('adj.loading');
  const bitmap = await decodeImage(file);
  if (loadId !== state.loadId) { bitmap.close?.(); return; }
  state.bitmap?.close?.();
  if (state.origUrl) URL.revokeObjectURL(state.origUrl);
  if (state.outUrl) URL.revokeObjectURL(state.outUrl);
  state.outUrl = null;
  state.outBlob = null;
  state.bitmap = bitmap;
  state.origFile = file;
  state.origUrl = URL.createObjectURL(file);

  $('#originalImg').src = state.origUrl;
  $('#resultImg').src = state.origUrl;
  document.getElementById('origSize').textContent = formatBytes(file.size);
  document.getElementById('resultSize').textContent = formatBytes(file.size);
  document.getElementById('viewOriginal').classList.remove('hidden');
  document.getElementById('workspace').classList.remove('hidden');
  document.getElementById('downloadBtn').classList.add('hidden');
  setStatus('status.idle');
  setProgress(100);

  adjustRender();
}

async function loadFiles(fileList) {
  const files = Array.from(fileList || []);
  if (!files.length) return;
  if (batch.running) { toast(t('batch.busy'), 'err'); return; }
  const loadId = state.loadId = (state.loadId || 0) + 1;
  state.renderId = (state.renderId || 0) + 1;
  if (files.length === 1) {
    $('#batchPanel').classList.add('hidden');
    $('#dropzone').classList.remove('hidden');
    resetBatch();
    await loadFile(files[0], loadId);
    return;
  }
  // Batch mode
  const items = await loadBatchFiles(files, (item) => {
    renderBatchGrid($('#batchGrid'), { ext: 'png' });
  });
  if (loadId !== state.loadId || !items.length) return;
  state.bitmap?.close?.();
  state.bitmap = null;
  if (state.origUrl) URL.revokeObjectURL(state.origUrl);
  if (state.outUrl) URL.revokeObjectURL(state.outUrl);
  state.origUrl = state.outUrl = state.outBlob = null;
  $('#batchZipBtn').classList.add('hidden');
  state.batchMode = true;
  $('#dropzone').classList.remove('hidden');
  $('#workspace').classList.add('hidden');
  $('#batchPanel').classList.remove('hidden');
  renderBatchGrid($('#batchGrid'), { ext: 'png' });
  setStatus('adj.batchLoaded', { n: items.length });
  notifyStatus('adj.batchLoaded', { n: items.length });
}

function formatBytes(bytes, decimals = 1) {
  if (bytes === 0) return '0 B';
  const k = 1024;
  const dm = decimals < 0 ? 0 : decimals;
  const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(dm)) + ' ' + sizes[i];
}

/* ---------------------------------------------------------- adjust (canvas color matrix) */
function adjustRender() {
  if (!state.bitmap) return;
  const renderId = state.renderId = (state.renderId || 0) + 1;
  state.outBlob = null;
  $('#downloadBtn').classList.add('hidden');
  state.busy = true;
  $('#runBtn').disabled = true;
  setStatus('adj.adjusting');
  setProgress(0);

  const t0 = performance.now();
  try {
    setProgress(30);
    const s = state.settings;
    const cv = renderToolCanvas(state.bitmap, s);
    const mime = s.format === 'webp' ? 'image/webp' : (s.format === 'jpeg' ? 'image/jpeg' : 'image/png');
    const quality = s.format !== 'png' ? (s.quality / 100) : undefined;

    cv.toBlob((blob) => {
      if (renderId !== state.renderId) return;
      if (!blob) { setStatus('status.error'); toast('Image encoding failed', 'err'); return; }
      if (state.outUrl) URL.revokeObjectURL(state.outUrl);
      state.outBlob = blob;
      state.outUrl = URL.createObjectURL(blob);
      $('#resultImg').src = state.outUrl;
      document.getElementById('resultSize').textContent = formatBytes(blob.size);
      document.getElementById('viewResult').classList.remove('hidden');
      document.getElementById('downloadBtn').classList.remove('hidden');

      const saving = ((state.origFile.size - blob.size) / state.origFile.size * 100);
      { const _sl = document.getElementById('savingLabel'); if (_sl) _sl.textContent = t('adj.saving', { pct: Math.round(saving) }); }

      const ms = Math.round(performance.now() - t0);
      setStatus('adj.done', { ms });
      setProgress(100);
    }, mime, quality);

  } catch (err) {
    console.error(err);
    setStatus('status.error');
    toast(err.message || 'Adjust failed', 'err');
  } finally {
    state.busy = false;
    $('#runBtn').disabled = false;
  }
}

function renderToolCanvas(bitmap, s) {
  const w = bitmap.width;
  const h = bitmap.height;

  const cv = document.createElement('canvas');
  cv.width = w;
  cv.height = h;
  const ctx = cv.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(bitmap, 0, 0, w, h);


  const img = ctx.getImageData(0, 0, w, h);
  const d = img.data;

  // Parse settings
  const brightness = s.brightness / 100;      // 1 = no change
  const contrast = s.contrast / 100;          // 1 = no change
  const saturation = s.saturation / 100;      // 1 = no change
  const hue = s.hue;                          // degrees

  // Precompute hue rotation matrix
  const hRad = (hue * Math.PI) / 180;
  const sinH = Math.sin(hRad);
  const cosH = Math.cos(hRad);

  // Hue rotation matrix (RGB -> RGB)
  // Based on standard hue rotation matrix
  const m00 = 0.213 + cosH * 0.787 - sinH * 0.213;
  const m01 = 0.715 - cosH * 0.715 - sinH * 0.715;
  const m02 = 0.072 - cosH * 0.072 + sinH * 0.963;
  const m10 = 0.213 - cosH * 0.213 + sinH * 0.143;
  const m11 = 0.715 + cosH * 0.285 + sinH * 0.140;
  const m12 = 0.072 - cosH * 0.072 - sinH * 0.283;
  const m20 = 0.213 - cosH * 0.213 - sinH * 0.787;
  const m21 = 0.715 - cosH * 0.715 + sinH * 0.715;
  const m22 = 0.072 + cosH * 0.928 + sinH * 0.072;

  const lumR = 0.2126, lumG = 0.7152, lumB = 0.0722;

  for (let i = 0; i < d.length; i += 4) {
    let r = d[i];
    let g = d[i + 1];
    let b = d[i + 2];

    // Saturation (interpolate between grayscale and original)
    const gray = lumR * r + lumG * g + lumB * b;
    r = gray + (r - gray) * saturation;
    g = gray + (g - gray) * saturation;
    b = gray + (b - gray) * saturation;

    // Hue rotation
    const hr = m00 * r + m01 * g + m02 * b;
    const hg = m10 * r + m11 * g + m12 * b;
    const hb = m20 * r + m21 * g + m22 * b;
    r = hr; g = hg; b = hb;

    // Contrast (around 0.5 midpoint)
    r = 127.5 + (r - 127.5) * contrast;
    g = 127.5 + (g - 127.5) * contrast;
    b = 127.5 + (b - 127.5) * contrast;

    // Brightness
    r *= brightness;
    g *= brightness;
    b *= brightness;

    d[i] = r < 0 ? 0 : r > 255 ? 255 : Math.round(r);
    d[i + 1] = g < 0 ? 0 : g > 255 ? 255 : Math.round(g);
    d[i + 2] = b < 0 ? 0 : b > 255 ? 255 : Math.round(b);
    // alpha unchanged
  }

  ctx.putImageData(img, 0, 0);


  return cv;
}

/* ---------------------------------------------------------- batch processing */
async function processBatchItem(item, onProgress) {
  const s = state.settings;
  const cv = renderToolCanvas(item.bitmap, s);
  const format = s.format === 'jpeg' ? 'jpeg' : s.format === 'webp' ? 'webp' : 'png';
  const quality = format === 'png' ? undefined : Number(s.quality) / 100;
  onProgress(90);
  return new Promise((resolve, reject) => {
    cv.toBlob((blob) => {
      if (!blob) return reject(new Error('Image encoding failed'));
      const ext = format === 'jpeg' ? 'jpg' : format;
      resolve({ blobUrl: URL.createObjectURL(blob), downloadName: item.name.replace(/\.[a-z]+$/i, '') + '-processed.' + ext });
    }, 'image/' + format, quality);
  });
}

/* ---------------------------------------------------------- download */
function download() {
  if (!state.outBlob) return;
  const url = URL.createObjectURL(state.outBlob);
  const ext = state.settings.format === 'webp' ? 'webp' : (state.settings.format === 'jpeg' ? 'jpg' : 'png');
  const a = document.createElement('a');
  a.href = url;
  a.download = 'adjusted-' + Date.now() + '.' + ext;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

/* ---------------------------------------------------------- settings */
function loadSettings() {
  if (!state.controls) return;
  for (const [key, value] of Object.entries(state.settings)) state.controls.setValue(key, value);
}

/* ---------------------------------------------------------- keyboard shortcuts */
window.addEventListener('keydown', (e) => {
  if (e.target.tagName === 'INPUT' && e.target.type === 'text') return;
  if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); adjustRender(); }
  if ((e.ctrlKey || e.metaKey) && e.key === 's') { e.preventDefault(); $('#downloadBtn').click(); }
});

/* ---------------------------------------------------------- debounced re-render */
function scheduleRender(fn) {
  if (!state.bitmap) return;
  // Immediately invalidate old encodes while the new settings are debounced.
  state.renderId = (state.renderId || 0) + 1;
  state.outBlob = null;
  $('#downloadBtn').classList.add('hidden');
  if (state.debounceTimer) clearTimeout(state.debounceTimer);
  state.debounceTimer = setTimeout(fn, 350);
}

function reportLoadError(error) { console.error(error); setStatus('status.error'); toast(t('batch.readError'), 'err'); }

/* ---------------------------------------------------------- boot */
async function boot() {
  bootChrome();
  state.registry = await store.getRegistry();
  const tool = state.registry.tools.find(t => t.id === 'adjust');
  state.tool = tool || null;
  document.getElementById('toolName').textContent = tool?.name || 'Color Adjust';
  document.getElementById('toolDesc').textContent = tool?.description || '';
  document.title = `${tool?.name || 'Color Adjust'} — ${t('nav.tools')}`;

  state.settings = {
    brightness: 100,
    contrast: 100,
    saturation: 100,
    hue: 0,
    format: 'png',
    quality: 92,
  };
  if (state.tool) Object.assign(state.settings, store.effectiveSettings(state.tool));

  // renderControls(container, schema, values, opts) — the old call passed
  // (schema, container, values, callback) and threw "schema is not iterable" at boot.
  state.controls = renderControls($('#sideControls'), state.tool?.settings || [], state.settings, {
    onChange: (key, val) => { state.settings[key] = val; store.setToolSetting('adjust', key, val); scheduleRender(adjustRender); },
  });

  $('#fileInput').addEventListener('change', (e) => {
    if (e.target.files.length) void loadFiles(Array.from(e.target.files)).catch(reportLoadError);
    e.target.value = '';
  });

  const dz = $('#dropzone');
  dz.addEventListener('click', () => $('#fileInput').click());
  dz.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); $('#fileInput').click(); } });
  dz.addEventListener('dragover', (e) => { e.preventDefault(); dz.classList.add('drag'); });
  dz.addEventListener('dragleave', () => dz.classList.remove('drag'));
  dz.addEventListener('drop', (e) => {
    e.preventDefault();
    dz.classList.remove('drag');
    if (e.dataTransfer.files.length) void loadFiles(e.dataTransfer.files).catch(reportLoadError);
  });

  window.addEventListener('paste', (e) => {
    if (e.target?.closest?.('input, textarea, [contenteditable="true"]')) return;
    const files = Array.from(e.clipboardData?.items || []).filter(item => item.type.startsWith('image/')).map(item => item.getAsFile()).filter(Boolean);
    if (files.length) void loadFiles(files).catch(reportLoadError);
  });

  $('#runBtn').addEventListener('click', adjustRender);
  $('#downloadBtn').addEventListener('click', download);
  $('#resetBtn').addEventListener('click', () => {
    for (const setting of state.tool?.settings || []) {
      state.controls.setValue(setting.key, setting.default);
      store.setToolSetting('adjust', setting.key, setting.default);
    }
    loadSettings();
    if (state.bitmap) adjustRender();
  });

  // The rest of the sidebar is schema-driven, so only these two static selects
  // need explicit wiring. Every lookup is optional — a missing element cannot break boot.
  const on = (id, ev, fn) => document.getElementById(id)?.addEventListener(ev, fn);
  on('formatSelect', 'change', (e) => { state.settings.format = e.target.value; scheduleRender(adjustRender); });
  on('maxDimSelect', 'change', (e) => { state.settings.maxDim = e.target.value; scheduleRender(adjustRender); });
  loadSettings();

  // Batch controls
  $('#batchRunBtn').addEventListener('click', async () => {
    batch.mode = 'adjust';
    batch.processFn = processBatchItem;
    batch.onProgress = (item, pct) => {
      renderBatchGrid($('#batchGrid'), { ext: 'png' });
      document.getElementById('batchProgress').textContent = item.name + ': ' + Math.round(pct) + '%';
    };
    batch.onComplete = (ok, total) => {
      document.getElementById('batchProgress').textContent = t('adj.batchDone', { ok, total });
      $('#batchZipBtn').classList.toggle('hidden', !ok);
      renderBatchGrid($('#batchGrid'), { ext: 'png' });
    };
    await runBatch();
  });

  $('#batchZipBtn').addEventListener('click', () => {
    void downloadBatchZip('adjust-batch.zip').catch(reportLoadError);
  });
}

boot().catch((e) => { console.error(e); toast('Failed to load tool', 'err'); });
