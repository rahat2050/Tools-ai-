/* Tools AI — Text Overlay tool page (100% client-side) */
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
  setStatus('to.batchLoaded', { n: items.length });
  toast(t('to.batchLoaded', { n: items.length }), 'ok');
}

/* ---------------------------------------------------------- apply text overlay (canvas) */
function apply() {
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
    const stroke = s.stroke === 'true';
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
      document.getElementById('savingLabel').textContent =
        t('to.saving', { pct: Math.round(saving) });

      const ms = Math.round(performance.now() - t0);
      setStatus('to.done', { ms });
      setProgress(100);
      toast(t('to.done'), 'ok');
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
  a.download = 'text-overlay-' + Date.now() + '.' + ext;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

/* ---------------------------------------------------------- settings */
function loadSettings() {
  const s = state.settings;
  document.getElementById('textInput').value = s.text;
  document.getElementById('fontSizeSlider').value = s.fontSize;
  document.getElementById('fontSizeVal').textContent = s.fontSize + '%';
  document.getElementById('fontSelect').value = s.font;
  document.getElementById('colorInput').value = s.color;
  document.getElementById('xSlider').value = s.x;
  document.getElementById('xVal').textContent = s.x + '%';
  document.getElementById('ySlider').value = s.y;
  document.getElementById('yVal').textContent = s.y + '%';
  document.getElementById('strokeToggle').checked = s.stroke === 'true';
  document.getElementById('strokeColor').value = s.strokeColor;
  document.getElementById('strokeWidthSlider').value = s.strokeWidth;
  document.getElementById('strokeWidthVal').textContent = s.strokeWidth + 'px';
  document.getElementById('alignSelect').value = s.align;
  document.getElementById('alphaSlider').value = s.alpha * 100;
  document.getElementById('alphaVal').textContent = Math.round(s.alpha * 100) + '%';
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

  renderControls(state.tool?.settings || [], $('#sideControls'), state.settings, (key, val) => {
    state.settings[key] = val;
    if (key === 'fontSize') document.getElementById('fontSizeVal').textContent = val + '%';
    if (key === 'x') document.getElementById('xVal').textContent = val + '%';
    if (key === 'y') document.getElementById('yVal').textContent = val + '%';
    if (key === 'strokeWidth') document.getElementById('strokeWidthVal').textContent = val + 'px';
    if (key === 'alpha') document.getElementById('alphaVal').textContent = Math.round(val * 100) + '%';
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
      text: 'Hello', fontSize: 10, font: 'sans-serif', color: '#ffffff',
      x: 50, y: 50, stroke: 'true', strokeColor: '#000000', strokeWidth: 3,
      align: 'center', alpha: 1, format: 'png', quality: 92,
    };
    loadSettings();
    if (state.bitmap) apply();
  });

  // Wire up controls
  document.getElementById('textInput').addEventListener('input', (e) => {
    state.settings.text = e.target.value;
    if (state.bitmap) apply();
  });
  document.getElementById('fontSizeSlider').addEventListener('input', (e) => {
    state.settings.fontSize = Number(e.target.value);
    document.getElementById('fontSizeVal').textContent = state.settings.fontSize + '%';
    if (state.debounceTimer) clearTimeout(state.debounceTimer);
    state.debounceTimer = setTimeout(() => { if (state.bitmap) apply(); }, 400);
  });
  document.getElementById('fontSelect').addEventListener('change', (e) => {
    state.settings.font = e.target.value;
    if (state.bitmap) apply();
  });
  document.getElementById('colorInput').addEventListener('input', (e) => {
    state.settings.color = e.target.value;
    if (state.bitmap) apply();
  });
  document.getElementById('xSlider').addEventListener('input', (e) => {
    state.settings.x = Number(e.target.value);
    document.getElementById('xVal').textContent = state.settings.x + '%';
    if (state.debounceTimer) clearTimeout(state.debounceTimer);
    state.debounceTimer = setTimeout(() => { if (state.bitmap) apply(); }, 400);
  });
  document.getElementById('ySlider').addEventListener('input', (e) => {
    state.settings.y = Number(e.target.value);
    document.getElementById('yVal').textContent = state.settings.y + '%';
    if (state.debounceTimer) clearTimeout(state.debounceTimer);
    state.debounceTimer = setTimeout(() => { if (state.bitmap) apply(); }, 400);
  });
  document.getElementById('strokeToggle').addEventListener('change', (e) => {
    state.settings.stroke = e.target.checked ? 'true' : 'false';
    if (state.bitmap) apply();
  });
  document.getElementById('strokeColor').addEventListener('input', (e) => {
    state.settings.strokeColor = e.target.value;
    if (state.bitmap) apply();
  });
  document.getElementById('strokeWidthSlider').addEventListener('input', (e) => {
    state.settings.strokeWidth = Number(e.target.value);
    document.getElementById('strokeWidthVal').textContent = state.settings.strokeWidth + 'px';
    if (state.debounceTimer) clearTimeout(state.debounceTimer);
    state.debounceTimer = setTimeout(() => { if (state.bitmap) apply(); }, 400);
  });
  document.getElementById('alignSelect').addEventListener('change', (e) => {
    state.settings.align = e.target.value;
    if (state.bitmap) apply();
  });
  document.getElementById('alphaSlider').addEventListener('input', (e) => {
    state.settings.alpha = Number(e.target.value) / 100;
    document.getElementById('alphaVal').textContent = Math.round(state.settings.alpha * 100) + '%';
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
  const stroke = s.stroke === 'true';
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
