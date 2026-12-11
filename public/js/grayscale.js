/* Tools AI — Grayscale Converter tool page (100% client-side) */
import { t, pick, setLang, getLang, applyI18n } from './i18n.js';
import * as store from './store.js';
import { renderControls } from './controls.js';
import { batch, resetBatch, renderBatchGrid, runBatch, downloadBatchZip, loadBatchFiles, revokeBatchUrls } from './batch.js';
import { $, toast, setStatus, setProgress, formatBytes, downloadBlob, copyBlobToClipboard, canvasToBlob } from './tool-common.js';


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
  rerunPending: false,
  batchMode: false,
};

/* ---------------------------------------------------------- ui helpers */

/* ---------------------------------------------------------- load file */
async function loadFile(file) {
  setProgress(0);
  setStatus('gs.loading');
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
  const _cbh = document.getElementById('copyBtn'); if (_cbh) _cbh.classList.add('hidden');
  setStatus('idle');
  setProgress(100);

  convert();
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
    renderBatchGrid($('#batchGrid'), { ext: 'compress' });
  });
  if (!items.length) return;
  state.batchMode = true;
  $('#dropzone').classList.add('hidden');
  $('#workspace').classList.add('hidden');
  $('#batchPanel').classList.remove('hidden');
  renderBatchGrid($('#batchGrid'), { ext: 'compress' });
  setStatus('gs.batchLoaded', { n: items.length });
  toast(t('gs.batchLoaded', { n: items.length }), 'ok');
}


/* ---------------------------------------------------------- convert (canvas grayscale) */
async function convert() {
  if (!state.bitmap) return;
  if (state.busy) { state.rerunPending = true; return; }
  state.busy = true;
  $('#runBtn').disabled = true;
  setStatus('gs.converting');
  setProgress(0);

  const t0 = performance.now();
  try {
    setProgress(30);
    const s = state.settings;
    const w = state.bitmap.width;
    const h = state.bitmap.height;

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

    // Apply grayscale via pixel manipulation
    const img = ctx.getImageData(0, 0, drawW, drawH);
    const d = img.data;
    const mode = s.mode;
    for (let i = 0; i < d.length; i += 4) {
      const r = d[i], g = d[i + 1], b = d[i + 2];
      let gray;
      if (mode === 'average') {
        gray = (r + g + b) / 3;
      } else if (mode === 'luminance') {
        gray = 0.299 * r + 0.587 * g + 0.114 * b;
      } else if (mode === 'desaturation') {
        gray = (Math.max(r, g, b) + Math.min(r, g, b)) / 2;
      } else if (mode === 'red') {
        gray = r;
      } else if (mode === 'green') {
        gray = g;
      } else if (mode === 'blue') {
        gray = b;
      } else {
        gray = 0.299 * r + 0.587 * g + 0.114 * b;
      }
      const inv = s.invert ? 255 - gray : gray;
      const v = inv < 0 ? 0 : inv > 255 ? 255 : inv;
      d[i] = v; d[i + 1] = v; d[i + 2] = v;
    }
    ctx.putImageData(img, 0, 0);

    setProgress(90);

    // Encode
    const mime = s.format === 'webp' ? 'image/webp' : (s.format === 'jpeg' ? 'image/jpeg' : 'image/png');
    const quality = (s.format === 'jpeg' || s.format === 'webp') ? ((Number(s.quality) || 92) / 100) : undefined;

    const blob = await canvasToBlob(cv, mime, quality);
    if (state.outUrl) URL.revokeObjectURL(state.outUrl);
    state.outBlob = blob;
    state.outUrl = URL.createObjectURL(blob);
    $('#resultImg').src = state.outUrl;
    document.getElementById('resultSize').textContent = formatBytes(blob.size);
    document.getElementById('viewResult').classList.remove('hidden');
    document.getElementById('downloadBtn').classList.remove('hidden');
    const _cb = document.getElementById('copyBtn'); if (_cb) _cb.classList.remove('hidden');

    const saving = ((state.origFile.size - blob.size) / state.origFile.size * 100);
    const _sl=document.getElementById('savingLabel'); if(_sl) _sl.textContent =
      t('gs.saving', { pct: Math.round(saving) });

    const ms = Math.round(performance.now() - t0);
    setStatus('gs.done', { ms });
    setProgress(100);
    toast(t('gs.done'), 'ok');

  } catch (err) {
    console.error(err);
    setStatus('error');
    toast(err.message || 'Conversion failed', 'err');
  } finally {
    state.busy = false;
    $('#runBtn').disabled = false;
    if (state.rerunPending) {
      state.rerunPending = false;
      setTimeout(() => convert(), 0);
    }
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

  const img = ctx.getImageData(0, 0, drawW, drawH);
  const d = img.data;
  const mode = s.mode || 'luminance';
  for (let i = 0; i < d.length; i += 4) {
    const r = d[i], g = d[i + 1], b = d[i + 2];
    let gray;
    if (mode === 'average') gray = (r + g + b) / 3;
    else if (mode === 'luminance') gray = 0.299 * r + 0.587 * g + 0.114 * b;
    else if (mode === 'desaturation') gray = (Math.max(r, g, b) + Math.min(r, g, b)) / 2;
    else if (mode === 'red') gray = r;
    else if (mode === 'green') gray = g;
    else if (mode === 'blue') gray = b;
    else gray = 0.299 * r + 0.587 * g + 0.114 * b;
    const inv = s.invert ? 255 - gray : gray;
    const v = inv < 0 ? 0 : inv > 255 ? 255 : inv;
    d[i] = v; d[i + 1] = v; d[i + 2] = v;
  }
  ctx.putImageData(img, 0, 0);
  onProgress(80);

  const mime = s.format === 'webp' ? 'image/webp' : (s.format === 'jpeg' ? 'image/jpeg' : 'image/png');
  const quality = (s.format === 'jpeg' || s.format === 'webp') ? ((Number(s.quality) || 92) / 100) : undefined;
  const ext = s.format === 'webp' ? 'webp' : (s.format === 'jpeg' ? 'jpg' : 'png');

  return new Promise((resolve) => {
    cv.toBlob((blob) => {
      const blobUrl = URL.createObjectURL(blob);
      resolve({
        blobUrl,
        downloadName: item.name.replace(/\.[a-z]+$/i, '') + '-grayscale.' + ext,
      });
    }, mime, quality);
  });
}

/* ---------------------------------------------------------- download */
function download() {
  if (!state.outBlob) return;
  const ext = state.settings.format === 'webp' ? 'webp' : (state.settings.format === 'jpeg' ? 'jpg' : 'png');
  downloadBlob(state.outBlob, 'grayscale-' + Date.now() + '.' + ext);
}

/* ---------------------------------------------------------- settings */
function loadSettings() {
  if (state.controlRefs && state.settings) {
    for (const k of Object.keys(state.settings)) {
      try { state.controlRefs.setValue(k, state.settings[k]); } catch {}
    }
  }
}

/* ---------------------------------------------------------- keyboard shortcuts */
window.addEventListener('keydown', (e) => {
  if (e.target.tagName === 'INPUT' && e.target.type === 'text') return;
  if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); convert(); }
  if ((e.ctrlKey || e.metaKey) && e.key === 's') { e.preventDefault(); $('#downloadBtn').click(); }
});

/* ---------------------------------------------------------- boot */
async function boot() {
  store.loadAll();
  document.documentElement.dataset.theme = store.getGlobal('theme') === 'dark' ? 'dark' : 'light';
  setLang(store.getGlobal('lang') || 'en');
  document.documentElement.lang = getLang();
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
  applyI18n();

  state.registry = await store.getRegistry();
  const tool = state.registry.tools.find(t => t.id === 'grayscale');
  state.tool = tool || null;
  document.getElementById('toolName').textContent = (tool ? pick(tool, 'name') : '') || 'Grayscale Converter';
  document.getElementById('toolDesc').textContent = (tool ? pick(tool, 'description') : '') || '';
  document.title = `${(tool ? pick(tool, 'name') : '') || 'Grayscale Converter'} — ${t('nav.tools')}`;

  state.settings = {
    mode: 'luminance',
    invert: false,
    format: 'png',
    quality: 92,
    maxDim: 'original',
  };

  state.controlRefs = renderControls($('#sideControls'), state.tool?.settings || [], state.settings, { onChange: (key, val) => {
    state.settings[key] = val;
    if (state.debounceTimer) clearTimeout(state.debounceTimer);
    state.debounceTimer = setTimeout(() => { if (state.bitmap) convert(); }, 400);
  }, });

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

  $('#runBtn').addEventListener('click', convert);
  $('#downloadBtn').addEventListener('click', download);
  $('#resetBtn').addEventListener('click', () => {
    state.settings = { mode: 'luminance', invert: false, format: 'png', quality: 92, maxDim: 'original' };
    loadSettings();
    if (state.bitmap) convert();
  });

  const presetRow = document.getElementById('presetRow');
  const presets = [
    { label: 'Luminance', labelBn: 'লুমিন্যান্স', values: { mode: 'luminance', invert: false } },
    { label: 'Average', labelBn: 'গড়', values: { mode: 'average', invert: false } },
    { label: 'Desaturate', labelBn: 'স্যাচুরেশন কমান', values: { mode: 'desaturate', invert: false } },
    { label: 'Invert', labelBn: 'উল্টো', values: { mode: 'luminance', invert: true } },
  ];
  if (presetRow) {
    presets.forEach(p => {
      const btn = document.createElement('button');
      btn.className = 'iconbtn';
      btn.textContent = pick(p, 'label');
      btn.addEventListener('click', () => {
        Object.assign(state.settings, p.values);
        loadSettings();
        if (state.bitmap) convert();
      });
      presetRow.appendChild(btn);
    });
  }

  // Batch controls
  $('#batchRunBtn').addEventListener('click', async () => {
    batch.mode = 'grayscale';
    batch.processFn = processBatchItem;
    batch.onProgress = (item, pct) => {
      renderBatchGrid($('#batchGrid'), { ext: 'compress' });
      document.getElementById('batchProgress').textContent = item.name + ': ' + Math.round(pct) + '%';
    };
    batch.onComplete = (ok, total) => {
      document.getElementById('batchProgress').textContent = t('gs.batchDone', { ok, total });
      $('#batchZipBtn').classList.remove('hidden');
      renderBatchGrid($('#batchGrid'), { ext: 'compress' });
    };
    await runBatch();
  });

  $('#batchZipBtn').addEventListener('click', () => {
    downloadBatchZip('grayscale-batch.zip');
  });
}


  const copyBtn = $('#copyBtn');
  if (copyBtn) copyBtn.addEventListener('click', () => {
    if (state.outBlob) copyBlobToClipboard(state.outBlob);
  });
/* ---------------------------------------------------------- paste */
window.addEventListener('paste', (e) => {
  const tag = (e.target?.tagName || '').toLowerCase();
  if (tag === 'input' || tag === 'textarea' || e.target?.isContentEditable) return;
  const items = e.clipboardData?.items || [];
  for (const it of items) {
    if (it.type && it.type.startsWith('image/')) {
      const file = it.getAsFile();
      if (file) { e.preventDefault(); loadFile(file); return; }
    }
  }
});

boot().catch((e) => { console.error(e); toast('Failed to load tool', 'err'); });
