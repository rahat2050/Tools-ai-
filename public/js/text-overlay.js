/* Tools AI — Text Overlay tool page (100% client-side) */
import { t, pick, setLang, getLang } from './i18n.js';
import * as store from './store.js';
import { renderControls } from './controls.js';
import { batch, resetBatch, renderBatchGrid, runBatch, downloadBatchZip, loadBatchFiles, revokeBatchUrls } from './batch.js';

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
async function loadFile(file) {
  setProgress(0);
  setStatus('to.loading');
  const bitmap = await createImageBitmap(file);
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

  applyTextRender();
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
  if (files.length === 1) {
    $('#batchPanel').classList.add('hidden');
    $('#dropzone').classList.remove('hidden');
    await loadFile(files[0]);
    return;
  }
  const items = await loadBatchFiles(files, (item) => {
    renderBatchGrid($('#batchGrid'), { ext: 'png' });
  });
  if (!items.length) return;
  state.batchMode = true;
  $('#dropzone').classList.add('hidden');
  $('#workspace').classList.add('hidden');
  $('#batchPanel').classList.remove('hidden');
  renderBatchGrid($('#batchGrid'), { ext: 'png' });
  setStatus('to.batchLoaded', { n: items.length });
  notifyStatus('to.batchLoaded', { n: items.length });
}

/* ---------------------------------------------------------- apply text overlay (canvas) */
function applyTextRender() {
  if (!state.bitmap) return;
  state.busy = true;
  $('#runBtn').disabled = true;
  setStatus('to.applying');
  setProgress(0);

  const t0 = performance.now();
  try {
    setProgress(30);
    const s = state.settings;
    const w = state.bitmap.width;
    const h = state.bitmap.height;

    const cv = document.createElement('canvas');
    cv.width = w;
    cv.height = h;
    const ctx = cv.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(state.bitmap, 0, 0, w, h);

    setProgress(60);

    // Text settings
    const text = s.text || '';
    const fontSize = Math.max(12, Math.round((s.fontSize / 100) * Math.min(w, h)));
    const font = s.font || 'sans-serif';
    const color = s.color || '#ffffff';
    const x = (s.x / 100) * w;
    const y = (s.y / 100) * h;
    const stroke = s.stroke === true || s.stroke === 'true';
    const strokeColor = s.strokeColor || '#000000';
    const strokeWidth = s.strokeWidth || 3;
    const align = s.align || 'center';
    const alpha = s.alpha || 1;

    if (text) {
      ctx.font = `${fontSize}px ${font}`;
      ctx.textAlign = align;
      ctx.textBaseline = 'middle';
      ctx.globalAlpha = alpha;

      if (stroke) {
        ctx.strokeStyle = strokeColor;
        ctx.lineWidth = strokeWidth;
        ctx.strokeText(text, x, y);
      }

      ctx.fillStyle = color;
      ctx.fillText(text, x, y);
      ctx.globalAlpha = 1;
    }

    setProgress(90);

    const mime = s.format === 'webp' ? 'image/webp' : (s.format === 'jpeg' ? 'image/jpeg' : 'image/png');
    const quality = s.format === 'jpeg' ? (s.quality / 100) : undefined;

    cv.toBlob((blob) => {
      state.outBlob = blob;
      state.outUrl = URL.createObjectURL(blob);
      $('#resultImg').src = state.outUrl;
      document.getElementById('resultSize').textContent = formatBytes(blob.size);
      document.getElementById('viewResult').classList.remove('hidden');
      document.getElementById('downloadBtn').classList.remove('hidden');

      const saving = ((state.origFile.size - blob.size) / state.origFile.size * 100);
      { const _sl = document.getElementById('savingLabel'); if (_sl) _sl.textContent = t('to.saving', { pct: Math.round(saving) }); }

      const ms = Math.round(performance.now() - t0);
      setStatus('to.done', { ms });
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
  a.download = 'text-overlay-' + Date.now() + '.' + ext;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

/* ---------------------------------------------------------- settings */
function hydrateControls() {
  const s = state.settings;
  { const _el = document.getElementById('textInput'); if (_el) _el.value = s.text; }
  { const _el = document.getElementById('fontSizeSlider'); if (_el) _el.value = s.fontSize; }
  { const _el = document.getElementById('fontSizeVal'); if (_el) _el.textContent = s.fontSize + '%'; }
  { const _el = document.getElementById('fontSelect'); if (_el) _el.value = s.font; }
  { const _el = document.getElementById('colorInput'); if (_el) _el.value = s.color; }
  { const _el = document.getElementById('xSlider'); if (_el) _el.value = s.x; }
  { const _el = document.getElementById('xVal'); if (_el) _el.textContent = s.x + '%'; }
  { const _el = document.getElementById('ySlider'); if (_el) _el.value = s.y; }
  { const _el = document.getElementById('yVal'); if (_el) _el.textContent = s.y + '%'; }
  { const _el = document.getElementById('strokeToggle'); if (_el) _el.checked = (s.stroke === true || s.stroke === 'true'); }
  { const _el = document.getElementById('strokeColor'); if (_el) _el.value = s.strokeColor; }
  { const _el = document.getElementById('strokeWidthSlider'); if (_el) _el.value = s.strokeWidth; }
  { const _el = document.getElementById('strokeWidthVal'); if (_el) _el.textContent = s.strokeWidth + 'px'; }
  { const _el = document.getElementById('alignSelect'); if (_el) _el.value = s.align; }
  { const _el = document.getElementById('alphaSlider'); if (_el) _el.value = s.alpha * 100; }
  { const _el = document.getElementById('alphaVal'); if (_el) _el.textContent = Math.round(s.alpha * 100) + '%'; }
  { const _el = document.getElementById('formatSelect'); if (_el) _el.value = s.format; }
  { const _el = document.getElementById('qualitySlider'); if (_el) _el.value = s.quality; }
  { const _el = document.getElementById('qualityVal'); if (_el) _el.textContent = s.quality + '%'; }
}

/* ---------------------------------------------------------- keyboard shortcuts */
window.addEventListener('keydown', (e) => {
  if (e.target.tagName === 'INPUT' && e.target.type === 'text') return;
  if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); applyTextRender(); }
  if ((e.ctrlKey || e.metaKey) && e.key === 's') { e.preventDefault(); $('#downloadBtn').click(); }
});

/* ---------------------------------------------------------- debounced re-render */
function scheduleRender(fn) {
  if (!state.bitmap) return;
  if (state.debounceTimer) clearTimeout(state.debounceTimer);
  state.debounceTimer = setTimeout(fn, 350);
}

/* ---------------------------------------------------------- boot */
async function boot() {
  bootChrome();
  state.registry = await store.getRegistry();
  const tool = state.registry.tools.find(t => t.id === 'text-overlay');
  state.tool = tool || null;
  document.getElementById('toolName').textContent = tool?.name || 'Text Overlay';
  document.getElementById('toolDesc').textContent = tool?.description || '';
  document.title = `${tool?.name || 'Text Overlay'} — ${t('nav.tools')}`;

  state.settings = {
    text: 'Hello',
    fontSize: 10,
    font: 'sans-serif',
    color: '#ffffff',
    x: 50,
    y: 50,
    stroke: 'true',
    strokeColor: '#000000',
    strokeWidth: 3,
    align: 'center',
    alpha: 1,
    format: 'png',
    quality: 92,
  };

  // renderControls(container, schema, values, opts) — the old call passed
  // (schema, container, values, callback) and threw "schema is not iterable" at boot.
  renderControls($('#sideControls'), state.tool?.settings || [], state.settings, {
    onChange: (key, val) => { state.settings[key] = val; scheduleRender(applyTextRender); },
  });

  $('#fileInput').addEventListener('change', (e) => {
    if (e.target.files.length) loadFiles(e.target.files);
  });

  const dz = $('#dropzone');
  dz.addEventListener('click', () => $('#fileInput').click());
  dz.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); $('#fileInput').click(); } });
  dz.addEventListener('dragover', (e) => { e.preventDefault(); dz.classList.add('drag'); });
  dz.addEventListener('dragleave', () => dz.classList.remove('drag'));
  dz.addEventListener('drop', (e) => {
    e.preventDefault();
    dz.classList.remove('drag');
    if (e.dataTransfer.files[0]) loadFiles(e.dataTransfer.files);
  });

  $('#runBtn').addEventListener('click', applyTextRender);
  $('#downloadBtn').addEventListener('click', download);
  $('#resetBtn').addEventListener('click', () => {
    state.settings = {
      text: 'Hello', fontSize: 10, font: 'sans-serif', color: '#ffffff',
      x: 50, y: 50, stroke: 'true', strokeColor: '#000000', strokeWidth: 3,
      align: 'center', alpha: 1, format: 'png', quality: 92,
    };
    hydrateControls();
    if (state.bitmap) applyTextRender();
  });

  // The rest of the sidebar is schema-driven, so only these two static selects
  // need explicit wiring. Every lookup is optional — a missing element cannot break boot.
  const on = (id, ev, fn) => document.getElementById(id)?.addEventListener(ev, fn);
  on('formatSelect', 'change', (e) => { state.settings.format = e.target.value; scheduleRender(applyTextRender); });
    hydrateControls();

  // Batch controls
  $('#batchRunBtn').addEventListener('click', async () => {
    batch.mode = 'text-overlay';
    batch.processFn = processBatchItem;
    batch.onProgress = (item, pct) => {
      renderBatchGrid($('#batchGrid'), { ext: 'png' });
      document.getElementById('batchProgress').textContent = item.name + ': ' + Math.round(pct) + '%';
    };
    batch.onComplete = (ok, total) => {
      document.getElementById('batchProgress').textContent = t('to.batchDone', { ok, total });
      $('#batchZipBtn').classList.remove('hidden');
      renderBatchGrid($('#batchGrid'), { ext: 'png' });
    };
    await runBatch();
  });

  $('#batchZipBtn').addEventListener('click', () => {
    downloadBatchZip('text-overlay-batch.zip');
  });
}

async function processBatchItem(item, onProgress) {
  const s = state.settings;
  const w = item.bitmap.width;
  const h = item.bitmap.height;

  const cv = document.createElement('canvas');
  cv.width = w;
  cv.height = h;
  const ctx = cv.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(item.bitmap, 0, 0, w, h);

  onProgress(30);

  const text = s.text || '';
  const fontSize = Math.max(12, Math.round((s.fontSize / 100) * Math.min(w, h)));
  const font = s.font || 'sans-serif';
  const color = s.color || '#ffffff';
  const x = (s.x / 100) * w;
  const y = (s.y / 100) * h;
  const stroke = s.stroke === true || s.stroke === 'true';
  const strokeColor = s.strokeColor || '#000000';
  const strokeWidth = s.strokeWidth || 3;
  const align = s.align || 'center';
  const alpha = s.alpha || 1;

  if (text) {
    ctx.font = `${fontSize}px ${font}`;
    ctx.textAlign = align;
    ctx.textBaseline = 'middle';
    ctx.globalAlpha = alpha;
    if (stroke) {
      ctx.strokeStyle = strokeColor;
      ctx.lineWidth = strokeWidth;
      ctx.strokeText(text, x, y);
    }
    ctx.fillStyle = color;
    ctx.fillText(text, x, y);
    ctx.globalAlpha = 1;
  }

  onProgress(90);

  return new Promise((resolve) => {
    cv.toBlob((blob) => {
      const blobUrl = URL.createObjectURL(blob);
      resolve({
        blobUrl,
        downloadName: item.name.replace(/\.[a-z]+$/i, '') + '-text.png',
      });
    }, 'image/png');
  });
}

boot().catch((e) => { console.error(e); toast('Failed to load tool', 'err'); });
