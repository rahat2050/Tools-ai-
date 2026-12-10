/* Tools AI — Image Crop tool page (100% client-side) */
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
  aspectLocked: false,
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
  setStatus('cr.loading');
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

  // Reset crop to full image
  state.settings.left = 0;
  state.settings.top = 0;
  state.settings.right = 100;
  state.settings.bottom = 100;
  loadSettingsUI();
  crop();
}

async function loadFiles(fileList) {
  const files = Array.from(fileList || []);
  if (files.length === 1) {
    $('#batchPanel').classList.add('hidden');
    $('#dropzone').classList.remove('hidden');
    await loadFile(files[0]);
    return;
  }
  // Batch mode
  const items = await loadBatchFiles(files, (item) => {
    renderBatchGrid($('#batchGrid'), { ext: 'png' });
  });
  if (!items.length) return;
  state.batchMode = true;
  $('#dropzone').classList.add('hidden');
  $('#workspace').classList.add('hidden');
  $('#batchPanel').classList.remove('hidden');
  renderBatchGrid($('#batchGrid'), { ext: 'png' });
  setStatus('cr.batchLoaded', { n: items.length });
  toast(t('cr.batchLoaded', { n: items.length }), 'ok');
}

function formatBytes(bytes, decimals = 1) {
  if (bytes === 0) return '0 B';
  const k = 1024;
  const dm = decimals < 0 ? 0 : decimals;
  const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(dm)) + ' ' + sizes[i];
}

/* ---------------------------------------------------------- crop (canvas) */
function crop() {
  if (!state.bitmap) return;
  state.busy = true;
  $('#runBtn').disabled = true;
  setStatus('cr.cropping');
  setProgress(0);

  const t0 = performance.now();
  try {
    setProgress(30);
    const s = state.settings;
    const w = state.bitmap.width;
    const h = state.bitmap.height;

    const left = Math.max(0, Math.min(100, s.left)) / 100;
    const top = Math.max(0, Math.min(100, s.top)) / 100;
    const right = Math.max(left + 0.01, Math.min(100, s.right)) / 100;
    const bottom = Math.max(top + 0.01, Math.min(100, s.bottom)) / 100;

    const outW = Math.max(1, Math.round(w * (right - left)));
    const outH = Math.max(1, Math.round(h * (bottom - top)));

    const cv = document.createElement('canvas');
    cv.width = outW;
    cv.height = outH;
    const ctx = cv.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(state.bitmap,
      left * w, top * h, outW, outH,
      0, 0, outW, outH);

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
        t('cr.saving', { pct: Math.round(saving) });

      const dims = `${outW}×${outH}`;
      setStatus('cr.done', { ms: Math.round(performance.now() - t0), dims });
      setProgress(100);
      toast(t('cr.done'), 'ok');
    }, mime, quality);

  } catch (err) {
    console.error(err);
    setStatus('error');
    toast(err.message || 'Crop failed', 'err');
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

  const mime = s.format === 'webp' ? 'image/webp' : 'image/png';
  const quality = s.format === 'jpeg' ? (s.quality / 100) : undefined;

  return new Promise((resolve) => {
    cv.toBlob((blob) => {
      const blobUrl = URL.createObjectURL(blob);
      const ext = s.format === 'webp' ? 'webp' : 'png';
      resolve({
        blobUrl,
        downloadName: item.name.replace(/\.[a-z]+$/i, '') + '-processed.' + ext,
      });
    }, mime, quality);
  });
}

/* ---------------------------------------------------------- download */
function download() {
  if (!state.outBlob) return;
  const url = URL.createObjectURL(state.outBlob);
  const ext = state.settings.format === 'webp' ? 'webp' : (state.settings.format === 'jpeg' ? 'jpg' : 'png');
  const a = document.createElement('a');
  a.href = url;
  a.download = 'cropped-' + Date.now() + '.' + ext;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

/* ---------------------------------------------------------- aspect ratio presets */
function applyAspect(ratioName, ratioW, ratioH) {
  if (!state.bitmap) return;
  state.aspectLocked = true;
  const w = state.bitmap.width;
  const h = state.bitmap.height;
  const imgRatio = w / h;
  const targetRatio = ratioW / ratioH;

  let cropW, cropH;
  if (imgRatio > targetRatio) {
    // Image is wider than target — crop sides
    cropW = h * targetRatio;
    cropH = h;
  } else {
    // Image is taller than target — crop top/bottom
    cropW = w;
    cropH = w / targetRatio;
  }

  const left = Math.round((w - cropW) / 2 / w * 100);
  const top = Math.round((h - cropH) / 2 / h * 100);
  const right = Math.round((w - cropW) / 2 / w * 100 + cropW / w * 100);
  const bottom = Math.round((h - cropH) / 2 / h * 100 + cropH / h * 100);

  state.settings.left = left;
  state.settings.top = top;
  state.settings.right = right;
  state.settings.bottom = bottom;
  loadSettingsUI();
  crop();
}

/* ---------------------------------------------------------- settings */
function loadSettingsUI() {
  const s = state.settings;
  document.getElementById('leftSlider').value = s.left;
  document.getElementById('leftVal').textContent = s.left + '%';
  document.getElementById('topSlider').value = s.top;
  document.getElementById('topVal').textContent = s.top + '%';
  document.getElementById('rightSlider').value = s.right;
  document.getElementById('rightVal').textContent = s.right + '%';
  document.getElementById('bottomSlider').value = s.bottom;
  document.getElementById('bottomVal').textContent = s.bottom + '%';
  document.getElementById('formatSelect').value = s.format;
  document.getElementById('qualitySlider').value = s.quality;
  document.getElementById('qualityVal').textContent = s.quality + '%';
}

/* ---------------------------------------------------------- keyboard shortcuts */
window.addEventListener('keydown', (e) => {
  if (e.target.tagName === 'INPUT' && e.target.type === 'text') return;
  if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); crop(); }
  if ((e.ctrlKey || e.metaKey) && e.key === 's') { e.preventDefault(); $('#downloadBtn').click(); }
});

/* ---------------------------------------------------------- boot */
async function boot() {
  state.registry = await store.getRegistry();
  const tool = state.registry.tools.find(t => t.id === 'crop');
  state.tool = tool || null;
  document.getElementById('toolName').textContent = tool?.name || 'Image Crop';
  document.getElementById('toolDesc').textContent = tool?.description || '';
  document.title = `${tool?.name || 'Image Crop'} — ${t('nav.tools')}`;

  state.settings = {
    left: 0,
    top: 0,
    right: 100,
    bottom: 100,
    format: 'png',
    quality: 92,
  };

  renderControls(state.tool?.settings || [], $('#sideControls'), state.settings, (key, val) => {
    state.settings[key] = val;
    if (key === 'quality') document.getElementById('qualityVal').textContent = val + '%';
    if (state.debounceTimer) clearTimeout(state.debounceTimer);
    state.debounceTimer = setTimeout(() => { if (state.bitmap) crop(); }, 400);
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

  $('#runBtn').addEventListener('click', crop);
  $('#downloadBtn').addEventListener('click', download);
  $('#resetBtn').addEventListener('click', () => {
    state.settings = { left: 0, top: 0, right: 100, bottom: 100, format: 'png', quality: 92 };
    state.aspectLocked = false;
    loadSettingsUI();
    if (state.bitmap) crop();
  });

  // Wire up sliders
  ['left', 'top', 'right', 'bottom'].forEach(key => {
    document.getElementById(key + 'Slider').addEventListener('input', (e) => {
      state.settings[key] = Number(e.target.value);
      document.getElementById(key + 'Val').textContent = state.settings[key] + '%';
      if (state.debounceTimer) clearTimeout(state.debounceTimer);
      state.debounceTimer = setTimeout(() => { if (state.bitmap) crop(); }, 400);
    });
  });

  document.getElementById('formatSelect').addEventListener('change', (e) => {
    state.settings.format = e.target.value;
    if (state.bitmap) crop();
  });
  document.getElementById('qualitySlider').addEventListener('input', (e) => {
    state.settings.quality = Number(e.target.value);
    document.getElementById('qualityVal').textContent = state.settings.quality + '%';
    if (state.debounceTimer) clearTimeout(state.debounceTimer);
    state.debounceTimer = setTimeout(() => { if (state.bitmap) crop(); }, 400);
  });

  // Aspect ratio preset buttons
  const presets = [
    { name: 'free', w: 1, h: 1, label: 'cr.preset.free', labelBn: 'cr.preset.freeBn' },
    { name: '1:1', w: 1, h: 1, label: 'cr.preset.square', labelBn: 'cr.preset.squareBn' },
    { name: '4:3', w: 4, h: 3, label: 'cr.preset.4x3', labelBn: 'cr.preset.4x3Bn' },
    { name: '3:2', w: 3, h: 2, label: 'cr.preset.3x2', labelBn: 'cr.preset.3x2Bn' },
    { name: '16:9', w: 16, h: 9, label: 'cr.preset.16x9', labelBn: 'cr.preset.16x9Bn' },
  ];
  const presetRow = document.getElementById('presetRow');
  presets.forEach(p => {
    const btn = document.createElement('button');
    btn.className = 'iconbtn';
    btn.textContent = p.name;
    btn.title = t(p.label);
    btn.addEventListener('click', () => {
      if (p.name === 'free') {
        state.aspectLocked = false;
        // Reset to full image
        state.settings.left = 0;
        state.settings.top = 0;
        state.settings.right = 100;
        state.settings.bottom = 100;
        loadSettingsUI();
        crop();
      } else {
        applyAspect(p.name, p.w, p.h);
      }
    });
    presetRow.appendChild(btn);
  });
  // Batch controls
  $('#batchRunBtn').addEventListener('click', async () => {
    batch.mode = 'crop';
    batch.processFn = processBatchItem;
    batch.onProgress = (item, pct) => {
      renderBatchGrid($('#batchGrid'), { ext: 'png' });
      document.getElementById('batchProgress').textContent = item.name + ': ' + Math.round(pct) + '%';
    };
    batch.onComplete = (ok, total) => {
      document.getElementById('batchProgress').textContent = t('cr.batchDone', { ok, total });
      $('#batchZipBtn').classList.remove('hidden');
      renderBatchGrid($('#batchGrid'), { ext: 'png' });
    };
    await runBatch();
  });

  $('#batchZipBtn').addEventListener('click', () => {
    downloadBatchZip('crop-batch.zip');
  });
}
