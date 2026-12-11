/* Tools AI — Color Adjust tool page (100% client-side) */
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
  setStatus('adj.loading');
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

  adjust();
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
  setStatus('adj.batchLoaded', { n: items.length });
  toast(t('adj.batchLoaded', { n: items.length }), 'ok');
}


/* ---------------------------------------------------------- adjust (canvas color matrix) */
async function adjust() {
  if (!state.bitmap) return;
  if (state.busy) { state.rerunPending = true; return; }
  state.busy = true;
  $('#runBtn').disabled = true;
  setStatus('adj.adjusting');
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

    setProgress(50);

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
      r = 0.5 + (r - 0.5) * contrast;
      g = 0.5 + (g - 0.5) * contrast;
      b = 0.5 + (b - 0.5) * contrast;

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

    setProgress(80);

    // Encode
    const mime = s.format === 'webp' ? 'image/webp' : (s.format === 'jpeg' ? 'image/jpeg' : 'image/png');
    const quality = s.format === 'jpeg' ? (s.quality / 100) : undefined;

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
      t('adj.saving', { pct: Math.round(saving) });

    const ms = Math.round(performance.now() - t0);
    setStatus('adj.done', { ms });
    setProgress(100);
    toast(t('adj.done'), 'ok');

  } catch (err) {
    console.error(err);
    setStatus('error');
    toast(err.message || 'Adjust failed', 'err');
  } finally {
    state.busy = false;
    $('#runBtn').disabled = false;
    if (state.rerunPending) {
      state.rerunPending = false;
      setTimeout(() => adjust(), 0);
    }
  }
}

/* ---------------------------------------------------------- batch processing */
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

  const img = ctx.getImageData(0, 0, w, h);
  const d = img.data;
  const brightness = (Number(s.brightness) || 100) / 100;
  const contrast = (Number(s.contrast) || 100) / 100;
  const saturation = (Number(s.saturation) || 100) / 100;
  const hue = Number(s.hue) || 0;
  const hRad = (hue * Math.PI) / 180;
  const sinH = Math.sin(hRad);
  const cosH = Math.cos(hRad);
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
    let r = d[i], g = d[i + 1], b = d[i + 2];
    const gray = lumR * r + lumG * g + lumB * b;
    r = gray + (r - gray) * saturation;
    g = gray + (g - gray) * saturation;
    b = gray + (b - gray) * saturation;
    const hr = m00 * r + m01 * g + m02 * b;
    const hg = m10 * r + m11 * g + m12 * b;
    const hb = m20 * r + m21 * g + m22 * b;
    r = hr; g = hg; b = hb;
    r = 0.5 + (r - 0.5) * contrast;
    g = 0.5 + (g - 0.5) * contrast;
    b = 0.5 + (b - 0.5) * contrast;
    r *= brightness; g *= brightness; b *= brightness;
    d[i] = r < 0 ? 0 : r > 255 ? 255 : Math.round(r);
    d[i + 1] = g < 0 ? 0 : g > 255 ? 255 : Math.round(g);
    d[i + 2] = b < 0 ? 0 : b > 255 ? 255 : Math.round(b);
  }
  ctx.putImageData(img, 0, 0);
  onProgress(80);

  const mime = s.format === 'webp' ? 'image/webp' : (s.format === 'jpeg' ? 'image/jpeg' : 'image/png');
  const quality = (s.format === 'jpeg' || s.format === 'webp') ? ((Number(s.quality) || 92) / 100) : undefined;
  const ext = s.format === 'webp' ? 'webp' : (s.format === 'jpeg' ? 'jpg' : 'png');
  return new Promise((resolve) => {
    cv.toBlob((blob) => {
      const blobUrl = URL.createObjectURL(blob);
      resolve({ blobUrl, downloadName: item.name.replace(/\.[a-z]+$/i, '') + '-adjusted.' + ext });
    }, mime, quality);
  });
}

/* ---------------------------------------------------------- download */
function download() {
  if (!state.outBlob) return;
  const ext = state.settings.format === 'webp' ? 'webp' : (state.settings.format === 'jpeg' ? 'jpg' : 'png');
  downloadBlob(state.outBlob, 'adjusted-' + Date.now() + '.' + ext);
}

/* ---------------------------------------------------------- settings */
function loadSettings() {
  if (state.controlRefs && state.settings) {
    for (const k of Object.keys(state.settings)) state.controlRefs.setValue(k, state.settings[k]);
  }
}

/* ---------------------------------------------------------- keyboard shortcuts */
window.addEventListener('keydown', (e) => {
  if (e.target.tagName === 'INPUT' && e.target.type === 'text') return;
  if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); adjust(); }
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
  const tool = state.registry.tools.find(t => t.id === 'adjust');
  state.tool = tool || null;
  document.getElementById('toolName').textContent = (tool ? pick(tool, 'name') : '') || 'Color Adjust';
  document.getElementById('toolDesc').textContent = (tool ? pick(tool, 'description') : '') || '';
  document.title = `${(tool ? pick(tool, 'name') : '') || 'Color Adjust'} — ${t('nav.tools')}`;

  state.settings = {
    brightness: 100,
    contrast: 100,
    saturation: 100,
    hue: 0,
    format: 'png',
    quality: 92,
  };

  state.controlRefs = renderControls($('#sideControls'), state.tool?.settings || [], state.settings, { onChange: (key, val) => {
    state.settings[key] = val;
    if (state.debounceTimer) clearTimeout(state.debounceTimer);
    state.debounceTimer = setTimeout(() => { if (state.bitmap) adjust(); }, 400);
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

  $('#runBtn').addEventListener('click', adjust);
  $('#downloadBtn').addEventListener('click', download);
  $('#resetBtn').addEventListener('click', () => {
    state.settings = { brightness: 100, contrast: 100, saturation: 100, hue: 0, format: 'png', quality: 92 };
    loadSettings();
    if (state.bitmap) adjust();
  });

  const presetRow = document.getElementById('presetRow');
  const presets = [
    { label: 'Vivid', labelBn: 'প্রাণবন্ত', values: { brightness: 105, contrast: 115, saturation: 135, hue: 0 } },
    { label: 'Warm', labelBn: 'উষ্ণ', values: { brightness: 105, contrast: 105, saturation: 110, hue: -8 } },
    { label: 'Cool', labelBn: 'শীতল', values: { brightness: 100, contrast: 105, saturation: 95, hue: 12 } },
    { label: 'Fade', labelBn: 'ফেড', values: { brightness: 110, contrast: 85, saturation: 80, hue: 0 } },
    { label: 'B&W', labelBn: 'সাদা-কালো', values: { brightness: 100, contrast: 110, saturation: 0, hue: 0 } },
    { label: 'Reset', labelBn: 'রিসেট', values: { brightness: 100, contrast: 100, saturation: 100, hue: 0 } },
  ];
  if (presetRow) {
    presets.forEach(p => {
      const btn = document.createElement('button');
      btn.className = 'iconbtn';
      btn.textContent = pick(p, 'label');
      btn.addEventListener('click', () => {
        Object.assign(state.settings, p.values);
        loadSettings();
        if (state.bitmap) adjust();
      });
      presetRow.appendChild(btn);
    });
  }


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
      $('#batchZipBtn').classList.remove('hidden');
      renderBatchGrid($('#batchGrid'), { ext: 'png' });
    };
    await runBatch();
  });

  $('#batchZipBtn').addEventListener('click', () => {
    downloadBatchZip('adjust-batch.zip');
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
