/* Tools AI — Border / Frame tool page (100% client-side) */
import { t, pick, setLang, getLang } from './i18n.js';
import * as store from './store.js';
import { renderControls } from './controls.js';
import { drawBorder, borderOutput } from './border-canvas.js';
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
  setStatus('bd.loading');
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

  applyRender();
}

function formatBytes(bytes, decimals = 1) {
  if (bytes === 0) return '0 B';
  const k = 1024;
  const dm = decimals < 0 ? 0 : decimals;
  const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(dm)) + ' ' + sizes[i];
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
  setStatus('bd.batchLoaded', { n: items.length });
  notifyStatus('bd.batchLoaded', { n: items.length });
}

/* ---------------------------------------------------------- apply border (canvas) */
function applyRender() {
  if (!state.bitmap) return;
  const renderId = state.renderId = (state.renderId || 0) + 1;
  state.outBlob = null;
  $('#downloadBtn').classList.add('hidden');
  state.busy = true;
  $('#runBtn').disabled = true;
  setStatus('bd.applying');
  setProgress(0);

  const t0 = performance.now();
  try {
    setProgress(30);
    const s = state.settings;
    const cv = drawBorder(document.createElement('canvas'), state.bitmap, s);
    const { mime, quality } = borderOutput(s);
    setProgress(70);

    cv.toBlob((blob) => {
      if (renderId !== state.renderId) return;
      if (!blob) { setStatus('status.error'); toast('Could not encode image', 'err'); return; }
      if (state.outUrl) URL.revokeObjectURL(state.outUrl);
      state.outBlob = blob;
      state.outUrl = URL.createObjectURL(blob);
      $('#resultImg').src = state.outUrl;
      document.getElementById('resultSize').textContent = formatBytes(blob.size);
      document.getElementById('viewResult').classList.remove('hidden');
      document.getElementById('downloadBtn').classList.remove('hidden');

      const saving = ((state.origFile.size - blob.size) / state.origFile.size * 100);
      { const _sl = document.getElementById('savingLabel'); if (_sl) _sl.textContent = t('bd.saving', { pct: Math.round(saving) }); }

      const ms = Math.round(performance.now() - t0);
      setStatus('bd.done', { ms });
      setProgress(100);
    }, mime, quality);

  } catch (err) {
    console.error(err);
    setStatus('status.error');
    toast(err.message || 'Apply failed', 'err');
  } finally {
    state.busy = false;
    $('#runBtn').disabled = false;
  }
}

/* ---------------------------------------------------------- download */
function download() {
  if (!state.outBlob) return;
  const url = URL.createObjectURL(state.outBlob);
  const ext = state.settings.format === 'webp' ? 'webp' : (state.settings.format === 'jpeg' ? 'jpg' : 'png');
  const a = document.createElement('a');
  a.href = url;
  a.download = 'bordered-' + Date.now() + '.' + ext;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

/* ---------------------------------------------------------- settings */
function loadSettings() {
  const s = state.settings;
  { const _el = document.getElementById('borderWidthSlider'); if (_el) _el.value = s.borderWidth; }
  { const _el = document.getElementById('borderWidthVal'); if (_el) _el.textContent = s.borderWidth + 'px'; }
  { const _el = document.getElementById('borderColor'); if (_el) _el.value = s.borderColor; }
  { const _el = document.getElementById('roundedToggle'); if (_el) _el.checked = (s.rounded === true || s.rounded === 'true'); }
  { const _el = document.getElementById('radiusSlider'); if (_el) _el.value = s.radius; }
  { const _el = document.getElementById('radiusVal'); if (_el) _el.textContent = s.radius + 'px'; }
  { const _el = document.getElementById('innerToggle'); if (_el) _el.checked = (s.inner === true || s.inner === 'true'); }
  { const _el = document.getElementById('innerColor'); if (_el) _el.value = s.innerColor; }
  { const _el = document.getElementById('innerWidthSlider'); if (_el) _el.value = s.innerWidth; }
  { const _el = document.getElementById('innerWidthVal'); if (_el) _el.textContent = s.innerWidth + 'px'; }
  { const _el = document.getElementById('formatSelect'); if (_el) _el.value = s.format; }
  { const _el = document.getElementById('qualitySlider'); if (_el) _el.value = s.quality; }
  { const _el = document.getElementById('qualityVal'); if (_el) _el.textContent = s.quality + '%'; }
}

/* ---------------------------------------------------------- keyboard shortcuts */
window.addEventListener('keydown', (e) => {
  if (e.target.tagName === 'INPUT' && e.target.type === 'text') return;
  if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); applyRender(); }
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
  const tool = state.registry.tools.find(t => t.id === 'border');
  state.tool = tool || null;
  document.getElementById('toolName').textContent = tool?.name || 'Border / Frame';
  document.getElementById('toolDesc').textContent = tool?.description || '';
  document.title = `${tool?.name || 'Border / Frame'} — ${t('nav.tools')}`;

  state.settings = {
    borderWidth: 20,
    borderColor: '#ffffff',
    rounded: 'false',
    radius: 0,
    inner: 'false',
    innerColor: '#000000',
    innerWidth: 0,
    format: 'png',
    quality: 92,
  };
  if (state.tool) Object.assign(state.settings, store.effectiveSettings(state.tool));

  // renderControls(container, schema, values, opts) — the old call passed
  // (schema, container, values, callback) and threw "schema is not iterable" at boot.
  const controls = renderControls($('#sideControls'), state.tool?.settings || [], state.settings, {
    onChange: (key, val) => { state.settings[key] = val; store.setToolSetting('border', key, val); scheduleRender(applyRender); },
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
    if (e.dataTransfer.files[0]) void loadFiles(e.dataTransfer.files).catch(reportLoadError);
  });

  window.addEventListener('paste', (e) => {
    if (e.target?.closest?.('input, textarea, [contenteditable="true"]')) return;
    const files = Array.from(e.clipboardData?.items || []).filter(item => item.type.startsWith('image/')).map(item => item.getAsFile()).filter(Boolean);
    if (files.length) void loadFiles(files).catch(reportLoadError);
  });

  $('#runBtn').addEventListener('click', applyRender);
  $('#downloadBtn').addEventListener('click', download);
  $('#resetBtn').addEventListener('click', () => {
    for (const setting of state.tool?.settings || []) {
      controls.setValue(setting.key, setting.default);
      store.setToolSetting('border', setting.key, setting.default);
    }
    if (state.bitmap) applyRender();
  });

  // The rest of the sidebar is schema-driven, so only these two static selects
  // need explicit wiring. Every lookup is optional — a missing element cannot break boot.
  const on = (id, ev, fn) => document.getElementById(id)?.addEventListener(ev, fn);
  on('formatSelect', 'change', (e) => { state.settings.format = e.target.value; scheduleRender(applyRender); });
  on('maxDimSelect', 'change', (e) => { state.settings.maxDim = e.target.value; scheduleRender(applyRender); });
  loadSettings();

  // Batch controls
  $('#batchRunBtn').addEventListener('click', async () => {
    batch.mode = 'border';
    batch.processFn = processBatchItem;
    batch.onProgress = (item, pct) => {
      renderBatchGrid($('#batchGrid'), { ext: 'png' });
      document.getElementById('batchProgress').textContent = item.name + ': ' + Math.round(pct) + '%';
    };
    batch.onComplete = (ok, total) => {
      document.getElementById('batchProgress').textContent = t('bd.batchDone', { ok, total });
      $('#batchZipBtn').classList.toggle('hidden', !ok);
      renderBatchGrid($('#batchGrid'), { ext: 'png' });
    };
    await runBatch();
  });

  $('#batchZipBtn').addEventListener('click', () => {
    void downloadBatchZip('border-batch.zip').catch(reportLoadError);
  });
}

async function processBatchItem(item, onProgress) {
  const settings = state.settings;
  const cv = drawBorder(document.createElement('canvas'), item.bitmap, settings);
  const { mime, ext, quality } = borderOutput(settings);
  onProgress(90);
  return new Promise((resolve, reject) => {
    cv.toBlob((blob) => {
      if (!blob) return reject(new Error('Could not encode image'));
      resolve({
        blobUrl: URL.createObjectURL(blob),
        downloadName: item.name.replace(/\.[a-z]+$/i, '') + '-bordered.' + ext,
      });
    }, mime, quality);
  });
}

boot().catch((e) => { console.error(e); toast('Failed to load tool', 'err'); });
