/* Tools AI — Border / Frame tool page (100% client-side) */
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
  setStatus('bd.loading');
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

  apply();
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
  setStatus('bd.batchLoaded', { n: items.length });
  toast(t('bd.batchLoaded', { n: items.length }), 'ok');
}

/* ---------------------------------------------------------- apply border (canvas) */
function apply() {
  if (!state.bitmap) return;
  state.busy = true;
  $('#runBtn').disabled = true;
  setStatus('bd.applying');
  setProgress(0);

  const t0 = performance.now();
  try {
    setProgress(30);
    const s = state.settings;
    const w = state.bitmap.width;
    const h = state.bitmap.height;

    const borderW = s.borderWidth || 0;
    const borderColor = s.borderColor || '#ffffff';
    const rounded = s.rounded === 'true';
    const radius = s.radius || 0;
    const inner = s.inner === 'true';
    const innerColor = s.innerColor || '#000000';
    const innerWidth = s.innerWidth || 0;

    const outW = w + borderW * 2;
    const outH = h + borderW * 2;

    const cv = document.createElement('canvas');
    cv.width = outW;
    cv.height = outH;
    const ctx = cv.getContext('2d', { willReadFrequently: true });

    // Draw border background
    ctx.fillStyle = borderColor;
    ctx.fillRect(0, 0, outW, outH);

    // Draw inner border if enabled
    if (inner && innerWidth > 0) {
      ctx.fillStyle = innerColor;
      ctx.fillRect(innerWidth, innerWidth, outW - innerWidth * 2, outH - innerWidth * 2);
    }

    // Draw image
    ctx.drawImage(state.bitmap, borderW + (inner ? innerWidth : 0), borderW + (inner ? innerWidth : 0));

    setProgress(70);

    // Encode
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
      document.getElementById('savingLabel').textContent =
        t('bd.saving', { pct: Math.round(saving) });

      const ms = Math.round(performance.now() - t0);
      setStatus('bd.done', { ms });
      setProgress(100);
      toast(t('bd.done'), 'ok');
    }, mime, quality);

  } catch (err) {
    console.error(err);
    setStatus('error');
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
  URL.revokeObjectURL(url);
}

/* ---------------------------------------------------------- settings */
function loadSettings() {
  const s = state.settings;
  document.getElementById('borderWidthSlider').value = s.borderWidth;
  document.getElementById('borderWidthVal').textContent = s.borderWidth + 'px';
  document.getElementById('borderColor').value = s.borderColor;
  document.getElementById('roundedToggle').checked = s.rounded === 'true';
  document.getElementById('radiusSlider').value = s.radius;
  document.getElementById('radiusVal').textContent = s.radius + 'px';
  document.getElementById('innerToggle').checked = s.inner === 'true';
  document.getElementById('innerColor').value = s.innerColor;
  document.getElementById('innerWidthSlider').value = s.innerWidth;
  document.getElementById('innerWidthVal').textContent = s.innerWidth + 'px';
  document.getElementById('formatSelect').value = s.format;
  document.getElementById('qualitySlider').value = s.quality;
  document.getElementById('qualityVal').textContent = s.quality + '%';
}

/* ---------------------------------------------------------- keyboard shortcuts */
window.addEventListener('keydown', (e) => {
  if (e.target.tagName === 'INPUT' && e.target.type === 'text') return;
  if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); apply(); }
  if ((e.ctrlKey || e.metaKey) && e.key === 's') { e.preventDefault(); $('#downloadBtn').click(); }
});

/* ---------------------------------------------------------- boot */
async function boot() {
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

  renderControls(state.tool?.settings || [], $('#sideControls'), state.settings, (key, val) => {
    state.settings[key] = val;
    if (key === 'borderWidth') document.getElementById('borderWidthVal').textContent = val + 'px';
    if (key === 'radius') document.getElementById('radiusVal').textContent = val + 'px';
    if (key === 'innerWidth') document.getElementById('innerWidthVal').textContent = val + 'px';
    if (key === 'quality') document.getElementById('qualityVal').textContent = val + '%';
    if (state.debounceTimer) clearTimeout(state.debounceTimer);
    state.debounceTimer = setTimeout(() => { if (state.bitmap) apply(); }, 400);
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

  $('#runBtn').addEventListener('click', apply);
  $('#downloadBtn').addEventListener('click', download);
  $('#resetBtn').addEventListener('click', () => {
    state.settings = {
      borderWidth: 20, borderColor: '#ffffff', rounded: 'false', radius: 0,
      inner: 'false', innerColor: '#000000', innerWidth: 0, format: 'png', quality: 92,
    };
    loadSettings();
    if (state.bitmap) apply();
  });

  // Wire up controls
  document.getElementById('borderWidthSlider').addEventListener('input', (e) => {
    state.settings.borderWidth = Number(e.target.value);
    document.getElementById('borderWidthVal').textContent = state.settings.borderWidth + 'px';
    if (state.debounceTimer) clearTimeout(state.debounceTimer);
    state.debounceTimer = setTimeout(() => { if (state.bitmap) apply(); }, 400);
  });
  document.getElementById('borderColor').addEventListener('input', (e) => {
    state.settings.borderColor = e.target.value;
    if (state.bitmap) apply();
  });
  document.getElementById('roundedToggle').addEventListener('change', (e) => {
    state.settings.rounded = e.target.checked ? 'true' : 'false';
    if (state.bitmap) apply();
  });
  document.getElementById('radiusSlider').addEventListener('input', (e) => {
    state.settings.radius = Number(e.target.value);
    document.getElementById('radiusVal').textContent = state.settings.radius + 'px';
    if (state.debounceTimer) clearTimeout(state.debounceTimer);
    state.debounceTimer = setTimeout(() => { if (state.bitmap) apply(); }, 400);
  });
  document.getElementById('innerToggle').addEventListener('change', (e) => {
    state.settings.inner = e.target.checked ? 'true' : 'false';
    if (state.bitmap) apply();
  });
  document.getElementById('innerColor').addEventListener('input', (e) => {
    state.settings.innerColor = e.target.value;
    if (state.bitmap) apply();
  });
  document.getElementById('innerWidthSlider').addEventListener('input', (e) => {
    state.settings.innerWidth = Number(e.target.value);
    document.getElementById('innerWidthVal').textContent = state.settings.innerWidth + 'px';
    if (state.debounceTimer) clearTimeout(state.debounceTimer);
    state.debounceTimer = setTimeout(() => { if (state.bitmap) apply(); }, 400);
  });
  document.getElementById('formatSelect').addEventListener('change', (e) => {
    state.settings.format = e.target.value;
    if (state.bitmap) apply();
  });
  document.getElementById('qualitySlider').addEventListener('input', (e) => {
    state.settings.quality = Number(e.target.value);
    document.getElementById('qualityVal').textContent = state.settings.quality + '%';
    if (state.debounceTimer) clearTimeout(state.debounceTimer);
    state.debounceTimer = setTimeout(() => { if (state.bitmap) apply(); }, 400);
  });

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
      $('#batchZipBtn').classList.remove('hidden');
      renderBatchGrid($('#batchGrid'), { ext: 'png' });
    };
    await runBatch();
  });

  $('#batchZipBtn').addEventListener('click', () => {
    downloadBatchZip('border-batch.zip');
  });
}

async function processBatchItem(item, onProgress) {
  const s = state.settings;
  const w = item.bitmap.width;
  const h = item.bitmap.height;

  const borderW = s.borderWidth || 0;
  const borderColor = s.borderColor || '#ffffff';
  const inner = s.inner === 'true';
  const innerColor = s.innerColor || '#000000';
  const innerWidth = s.innerWidth || 0;

  const outW = w + borderW * 2;
  const outH = h + borderW * 2;

  const cv = document.createElement('canvas');
  cv.width = outW;
  cv.height = outH;
  const ctx = cv.getContext('2d', { willReadFrequently: true });

  ctx.fillStyle = borderColor;
  ctx.fillRect(0, 0, outW, outH);

  if (inner && innerWidth > 0) {
    ctx.fillStyle = innerColor;
    ctx.fillRect(innerWidth, innerWidth, outW - innerWidth * 2, outH - innerWidth * 2);
  }

  ctx.drawImage(item.bitmap, borderW + (inner ? innerWidth : 0), borderW + (inner ? innerWidth : 0));

  onProgress(90);

  return new Promise((resolve) => {
    cv.toBlob((blob) => {
      const blobUrl = URL.createObjectURL(blob);
      resolve({
        blobUrl,
        downloadName: item.name.replace(/\.[a-z]+$/i, '') + '-bordered.png',
      });
    }, 'image/png');
  });
}

boot().catch((e) => { console.error(e); toast('Failed to load tool', 'err'); });
