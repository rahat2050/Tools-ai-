/* Tools AI — Image Filters tool page (100% client-side) */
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
  setStatus('flt.loading');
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

  filterRender();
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
  setStatus('flt.batchLoaded', { n: items.length });
  notifyStatus('flt.batchLoaded', { n: items.length });
}

function formatBytes(bytes, decimals = 1) {
  if (bytes === 0) return '0 B';
  const k = 1024;
  const dm = decimals < 0 ? 0 : decimals;
  const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(dm)) + ' ' + sizes[i];
}

/* ---------------------------------------------------------- filters */
function applyFilter(d, w, h, filter) {
  const len = d.length;
  if (filter === 'sepia') {
    for (let i = 0; i < len; i += 4) {
      const r = d[i], g = d[i + 1], b = d[i + 2];
      d[i] = Math.min(255, (r * 0.393) + (g * 0.769) + (b * 0.189));
      d[i + 1] = Math.min(255, (r * 0.349) + (g * 0.686) + (b * 0.168));
      d[i + 2] = Math.min(255, (r * 0.272) + (g * 0.534) + (b * 0.131));
    }
  } else if (filter === 'invert') {
    for (let i = 0; i < len; i += 4) {
      d[i] = 255 - d[i];
      d[i + 1] = 255 - d[i + 1];
      d[i + 2] = 255 - d[i + 2];
    }
  } else if (filter === 'grayscale') {
    for (let i = 0; i < len; i += 4) {
      const gray = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
      d[i] = gray; d[i + 1] = gray; d[i + 2] = gray;
    }
  } else if (filter === 'blur') {
    // Simple 3x3 box blur
    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        const i = (y * w + x) * 4;
        let r = 0, g = 0, b = 0;
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            const j = ((y + dy) * w + (x + dx)) * 4;
            r += d[j]; g += d[j + 1]; b += d[j + 2];
          }
        }
        d[i] = r / 9; d[i + 1] = g / 9; d[i + 2] = b / 9;
      }
    }
  } else if (filter === 'sharpen') {
    // Simple sharpen kernel
    const tmp = new Uint8ClampedArray(d);
    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        const i = (y * w + x) * 4;
        const c = tmp[i];
        const n = tmp[((y - 1) * w + x) * 4];
        const s = tmp[((y + 1) * w + x) * 4];
        const w_ = tmp[(y * w + (x - 1)) * 4];
        const e = tmp[(y * w + (x + 1)) * 4];
        d[i] = c * 5 - (n + s + w_ + e);
        d[i + 1] = tmp[i + 1] * 5 - (tmp[((y - 1) * w + x) * 4 + 1] + tmp[((y + 1) * w + x) * 4 + 1] + tmp[(y * w + (x - 1)) * 4 + 1] + tmp[(y * w + (x + 1)) * 4 + 1]);
        d[i + 2] = tmp[i + 2] * 5 - (tmp[((y - 1) * w + x) * 4 + 2] + tmp[((y + 1) * w + x) * 4 + 2] + tmp[(y * w + (x - 1)) * 4 + 2] + tmp[(y * w + (x + 1)) * 4 + 2]);
      }
    }
  } else if (filter === 'emboss') {
    const tmp = new Uint8ClampedArray(d);
    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        const i = (y * w + x) * 4;
        d[i] = 128 + tmp[((y - 1) * w + (x - 1)) * 4] - tmp[((y + 1) * w + (x + 1)) * 4];
        d[i + 1] = 128 + tmp[((y - 1) * w + x) * 4 + 1] - tmp[((y + 1) * w + (x + 1)) * 4 + 1];
        d[i + 2] = 128 + tmp[((y - 1) * w + (x + 1)) * 4 + 2] - tmp[((y + 1) * w + (x - 1)) * 4 + 2];
      }
    }
  }
  // Clamp all values
  for (let i = 0; i < len; i++) {
    d[i] = d[i] < 0 ? 0 : d[i] > 255 ? 255 : d[i];
  }
}

/* ---------------------------------------------------------- filter (canvas) */
function filterRender() {
  if (!state.bitmap) return;
  const renderId = state.renderId = (state.renderId || 0) + 1;
  state.outBlob = null;
  $('#downloadBtn').classList.add('hidden');
  state.busy = true;
  $('#runBtn').disabled = true;
  setStatus('flt.filtering');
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
      { const _sl = document.getElementById('savingLabel'); if (_sl) _sl.textContent = t('flt.saving', { pct: Math.round(saving) }); }

      const ms = Math.round(performance.now() - t0);
      setStatus('flt.done', { ms });
      setProgress(100);
    }, mime, quality);

  } catch (err) {
    console.error(err);
    setStatus('status.error');
    toast(err.message || 'Filter failed', 'err');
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
  applyFilter(d, w, h, s.filter);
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
  a.download = 'filtered-' + Date.now() + '.' + ext;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

/* ---------------------------------------------------------- settings */
function hydrateControls() {
  if (!state.controls) return;
  for (const [key, value] of Object.entries(state.settings)) state.controls.setValue(key, value);
}

/* ---------------------------------------------------------- keyboard shortcuts */
window.addEventListener('keydown', (e) => {
  if (e.target.tagName === 'INPUT' && e.target.type === 'text') return;
  if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); filterRender(); }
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
  const tool = state.registry.tools.find(t => t.id === 'filter');
  state.tool = tool || null;
  document.getElementById('toolName').textContent = tool?.name || 'Image Filters';
  document.getElementById('toolDesc').textContent = tool?.description || '';
  document.title = `${tool?.name || 'Image Filters'} — ${t('nav.tools')}`;

  state.settings = {
    filter: 'sepia',
    format: 'png',
    quality: 92,
  };
  if (state.tool) Object.assign(state.settings, store.effectiveSettings(state.tool));

  // renderControls(container, schema, values, opts) — the old call passed
  // (schema, container, values, callback) and threw "schema is not iterable" at boot.
  state.controls = renderControls($('#sideControls'), state.tool?.settings || [], state.settings, {
    onChange: (key, val) => { state.settings[key] = val; store.setToolSetting('filter', key, val); scheduleRender(filterRender); },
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

  $('#runBtn').addEventListener('click', filterRender);
  $('#downloadBtn').addEventListener('click', download);
  $('#resetBtn').addEventListener('click', () => {
    for (const setting of state.tool?.settings || []) {
      state.controls.setValue(setting.key, setting.default);
      store.setToolSetting('filter', setting.key, setting.default);
    }
    hydrateControls();
    if (state.bitmap) filterRender();
  });

  // The rest of the sidebar is schema-driven, so only these two static selects
  // need explicit wiring. Every lookup is optional — a missing element cannot break boot.
  const on = (id, ev, fn) => document.getElementById(id)?.addEventListener(ev, fn);
  on('formatSelect', 'change', (e) => { state.settings.format = e.target.value; scheduleRender(filterRender); });
  on('filterSelect', 'change', (e) => { state.settings.filter = e.target.value; scheduleRender(filterRender); });
    hydrateControls();

  // Batch controls
  $('#batchRunBtn').addEventListener('click', async () => {
    batch.mode = 'filter';
    batch.processFn = processBatchItem;
    batch.onProgress = (item, pct) => {
      renderBatchGrid($('#batchGrid'), { ext: 'png' });
      document.getElementById('batchProgress').textContent = item.name + ': ' + Math.round(pct) + '%';
    };
    batch.onComplete = (ok, total) => {
      document.getElementById('batchProgress').textContent = t('flt.batchDone', { ok, total });
      $('#batchZipBtn').classList.toggle('hidden', !ok);
      renderBatchGrid($('#batchGrid'), { ext: 'png' });
    };
    await runBatch();
  });

  $('#batchZipBtn').addEventListener('click', () => {
    void downloadBatchZip('filter-batch.zip').catch(reportLoadError);
  });
}

boot().catch((e) => { console.error(e); toast('Failed to load tool', 'err'); });
