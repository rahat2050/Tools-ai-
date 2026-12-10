/* Tools AI — Image Compressor tool page (100% client-side, no model needed) */
import { t, pick, setLang, getLang } from './i18n.js';
import * as store from './store.js';
import { renderControls } from './controls.js';
import { batch, resetBatch, renderBatchGrid, runBatch, downloadBatchZip, loadBatchFiles, revokeBatchUrls } from './batch.js';

const $ = (sel, root = document) => root.querySelector(sel);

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
  $('#statusLine').textContent = t(key, vars);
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
  setStatus('cc.loading');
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
  setStatus('idle');
  setProgress(100);

  // Auto-compress on load
  compress();
}

function formatBytes(bytes, decimals = 1) {
  if (bytes === 0) return '0 B';
  const k = 1024;
  const dm = decimals < 0 ? 0 : decimals;
  const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(dm)) + ' ' + sizes[i];
}

/* ---------------------------------------------------------- compress (client-side canvas) */
async function compress() {
  if (!state.bitmap) return;
  state.busy = true;
  $('#runBtn').disabled = true;
  setStatus('cc.compressing');
  setProgress(0);

  const t0 = performance.now();
  try {
    setProgress(30);
    const s = state.settings;
    const w = state.bitmap.width;
    const h = state.bitmap.height;

    // Build canvas at target size
    let drawW = w, drawH = h;
    if (s.maxDim && s.maxDim !== 'original') {
      const cap = Number(s.maxDim);
      const scale = Math.min(1, cap / Math.max(w, h));
      drawW = Math.max(1, Math.round(w * scale));
      drawH = Math.max(1, Math.round(h * scale));
    }

    const cv = document.createElement('canvas');
    cv.width = drawW;
    cv.height = drawH;
    const ctx = cv.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(state.bitmap, 0, 0, drawW, drawH);

    setProgress(60);

    // Encode
    const mime = s.format === 'webp' ? 'image/webp' : 'image/jpeg';
    const quality = s.quality / 100;

    cv.toBlob((blob) => {
      state.outBlob = blob;
      state.outUrl = URL.createObjectURL(blob);
      $('#resultImg').src = state.outUrl;
      document.getElementById('resultSize').textContent = formatBytes(blob.size);
      document.getElementById('viewResult').classList.remove('hidden');
      document.getElementById('downloadBtn').classList.remove('hidden');

      const saving = ((state.origFile.size - blob.size) / state.origFile.size * 100);
      document.getElementById('savingLabel').textContent =
        t('cc.saving', { pct: Math.round(saving) });

      const ms = Math.round(performance.now() - t0);
      setStatus('cc.done', { ms });
      setProgress(100);
      toast(t('cc.done'), 'ok');
    }, mime, quality);

  } catch (err) {
    console.error(err);
    setStatus('error');
    toast(err.message || 'Compression failed', 'err');
  } finally {
    state.busy = false;
    $('#runBtn').disabled = false;
  }
}

/* ---------------------------------------------------------- batch processing */
async function processBatchItem(item, onProgress) {
  const s = state.settings;
  const w = item.bitmap.width;
  const h = item.bitmap.height;

  let drawW = w, drawH = h;
  if (s.maxDim && s.maxDim !== 'original') {
    const cap = Number(s.maxDim);
    const scale = Math.min(1, cap / Math.max(w, h));
    drawW = Math.max(1, Math.round(w * scale));
    drawH = Math.max(1, Math.round(h * scale));
  }

  const cv = document.createElement('canvas');
  cv.width = drawW;
  cv.height = drawH;
  const ctx = cv.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(item.bitmap, 0, 0, drawW, drawH);

  onProgress(30);

  const mime = s.format === 'webp' ? 'image/webp' : 'image/jpeg';
  const quality = s.format === 'jpeg' ? (s.quality / 100) : undefined;

  return new Promise((resolve) => {
    cv.toBlob((blob) => {
      const blobUrl = URL.createObjectURL(blob);
      const ext = s.format === 'webp' ? 'webp' : 'jpg';
      resolve({
        blobUrl,
        downloadName: item.name.replace(/\.[a-z]+$/i, '') + '-compressed.' + ext,
      });
    }, mime, quality);
  });
}

/* ---------------------------------------------------------- download */
function download() {
  if (!state.outBlob) return;
  const url = URL.createObjectURL(state.outBlob);
  const ext = state.settings.format === 'webp' ? 'webp' : 'jpg';
  const a = document.createElement('a');
  a.href = url;
  a.download = 'compressed-' + Date.now() + '.' + ext;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

/* ---------------------------------------------------------- settings */
function loadSettings() {
  const s = state.settings;
  document.getElementById('qualitySlider').value = s.quality;
  document.getElementById('qualityVal').textContent = s.quality + '%';
  document.getElementById('maxDimSelect').value = s.maxDim;
  document.getElementById('formatSelect').value = s.format;
}

/* ---------------------------------------------------------- keyboard shortcuts */
window.addEventListener('keydown', (e) => {
  if (e.target.tagName === 'INPUT' && e.target.type === 'text') return;
  if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); compress(); }
  if ((e.ctrlKey || e.metaKey) && e.key === 's') { e.preventDefault(); $('#downloadBtn').click(); }
});

/* ---------------------------------------------------------- boot */
async function boot() {
  state.registry = await store.getRegistry();
  const tool = state.registry.tools.find(t => t.id === 'compress');
  state.tool = tool || null;
  document.getElementById('toolName').textContent = tool?.name || 'Image Compressor';
  document.getElementById('toolDesc').textContent = tool?.description || '';
  document.title = `${tool?.name || 'Image Compressor'} — ${t('nav.tools')}`;

  state.settings = {
    quality: 85,
    format: 'jpeg',
    maxDim: 'original',
  };

  renderControls(state.tool?.settings || [], $('#sideControls'), state.settings, (key, val) => {
    state.settings[key] = val;
    if (key === 'quality') document.getElementById('qualityVal').textContent = val + '%';
    if (key === 'maxDim') document.getElementById('maxDimSelect').value = val;
    if (key === 'format') document.getElementById('formatSelect').value = val;
    // Debounced recompress
    if (state.debounceTimer) clearTimeout(state.debounceTimer);
    state.debounceTimer = setTimeout(() => { if (state.bitmap) compress(); }, 400);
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
    if (e.dataTransfer.files[0]) loadFile(e.dataTransfer.files[0]);
  });

  $('#runBtn').addEventListener('click', compress);
  $('#downloadBtn').addEventListener('click', download);
  $('#resetBtn').addEventListener('click', () => {
    state.settings = { quality: 85, format: 'jpeg', maxDim: 'original' };
    loadSettings();
    if (state.bitmap) compress();
  });

  // Wire up explicit control elements
  document.getElementById('qualitySlider').addEventListener('input', (e) => {
    state.settings.quality = Number(e.target.value);
    document.getElementById('qualityVal').textContent = state.settings.quality + '%';
    if (state.debounceTimer) clearTimeout(state.debounceTimer);
    state.debounceTimer = setTimeout(() => { if (state.bitmap) compress(); }, 400);
  });
  document.getElementById('formatSelect').addEventListener('change', (e) => {
    state.settings.format = e.target.value;
    if (state.bitmap) compress();
  });
  document.getElementById('maxDimSelect').addEventListener('change', (e) => {
    state.settings.maxDim = e.target.value;
    if (state.bitmap) compress();
  });

  // Expose settings to renderControls (it will create its own UI elements)
  // The renderControls call above already handles tool.settings from registry
}

boot().catch((e) => { console.error(e); toast('Failed to load tool', 'err'); });
