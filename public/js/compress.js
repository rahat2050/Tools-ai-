/* Tools AI — Image Compressor tool page (100% client-side, no model needed) */
import { t, pick, setLang, getLang } from './i18n.js';
import * as store from './store.js';
import { renderControls } from './controls.js';
import { createSettingsHistory } from './settings-history.js';
import { batch, resetBatch, renderBatchGrid, runBatch, downloadBatchZip, loadBatchFiles, revokeBatchUrls } from './batch.js';
import { toast, setStatus, setProgress, formatBytes } from './ui.js';
import { bootChromeAndRegistry, buildSettings, wireImageInput, wireBatchButtons, mountSkeleton, clearSkeleton, bootError } from './tool-page.js';

import { decodeImage } from './image-input.js';
const $ = (sel, root = document) => root.querySelector(sel);

/* Translate the static markup and restore the saved theme. Until now every tool page
   fetched Bengali strings but only the dynamic controls were ever translated. */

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
/** Status line + a toast, so a change is never silent. */
function notifyStatus(key, vars) {
  toast(setStatus(key, vars), 'ok');
}

/* Sample a downscaled copy to detect any transparent pixels. */
function hasTransparency(bitmap) {
  try {
    const s = 32;
    const scale = Math.min(1, s / Math.max(bitmap.width, bitmap.height));
    const cv = document.createElement('canvas');
    cv.width = Math.max(1, Math.round(bitmap.width * scale));
    cv.height = Math.max(1, Math.round(bitmap.height * scale));
    const ctx = cv.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(bitmap, 0, 0, cv.width, cv.height);
    const data = ctx.getImageData(0, 0, cv.width, cv.height).data;
    for (let i = 3; i < data.length; i += 4) if (data[i] < 250) return true;
  } catch { /* fall back to opaque recommendation */ }
  return false;
}

/** Badge text = size + dimensions, so before/after is easy to compare (plan 4.2). */
function sizeBadge(bytes, w, h) { return `${formatBytes(bytes)} · ${w}×${h}`; }

/* Recommend WebP: it preserves transparency (JPEG flattens it) and is smaller than
   JPEG for opaque photos. Only the available formats (jpeg/webp) are offered. */
function showFormatRecommendation(bitmap) {
  const rec = $('#formatRec'), txt = $('#formatRecText'), btn = $('#formatRecApply');
  if (!rec || !txt || !btn || !bitmap) return;
  if (state.settings.format === 'webp') {
    txt.textContent = t('cc.recAlready');
    btn.classList.add('hidden');
  } else {
    txt.textContent = hasTransparency(bitmap) ? t('cc.recTransparent') : t('cc.recPhoto');
    btn.classList.remove('hidden');
  }
  rec.classList.remove('hidden');
}

/* ---------------------------------------------------------- load file */
async function loadFile(file, loadId) {
  setProgress(0);
  setStatus('cc.loading');
  $('#compareSlider')?.classList.add('hidden');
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
  const w = state.bitmap.width, h = state.bitmap.height;
  document.getElementById('origSize').textContent = sizeBadge(file.size, w, h);
  document.getElementById('resultSize').textContent = sizeBadge(file.size, w, h);
  document.getElementById('compareSlider').classList.remove('hidden');
  document.getElementById('workspace').classList.remove('hidden');
  document.getElementById('downloadBtn').classList.add('hidden');
  showFormatRecommendation(state.bitmap);
  setStatus('status.idle');
  setProgress(100);

  // Auto-compress on load
  state.history?.reset();
  compressRender();
}

/* Multi-file entry point: one file -> single preview, several -> batch queue. */
async function loadFiles(fileList) {
  const files = Array.from(fileList || []);
  if (!files.length) return;
  if (batch.running) { toast(t('batch.busy'), 'err'); return; }
  const loadId = state.loadId = (state.loadId || 0) + 1;
  state.renderId = (state.renderId || 0) + 1;
  if (!files.length) return;
  if (files.length === 1) {
    state.batchMode = false;
    $('#batchPanel').classList.add('hidden');
    $('#dropzone').classList.remove('hidden');
    resetBatch();
    await loadFile(files[0], loadId);
    return;
  }
  state.batchMode = true;
  resetBatch();
  const items = await loadBatchFiles(files, () => renderBatchGrid($('#batchGrid'), { ext: extFor(state.settings.format) }));
  if (loadId !== state.loadId || !items.length) return;
  state.bitmap?.close?.();
  state.bitmap = null;
  if (state.origUrl) URL.revokeObjectURL(state.origUrl);
  if (state.outUrl) URL.revokeObjectURL(state.outUrl);
  state.origUrl = state.outUrl = state.outBlob = null;
  $('#batchZipBtn').classList.add('hidden');
  $('#dropzone').classList.remove('hidden');
  $('#workspace').classList.add('hidden');
  $('#formatRec')?.classList.add('hidden');
  $('#batchPanel').classList.remove('hidden');
  renderBatchGrid($('#batchGrid'), { ext: extFor(state.settings.format) });
  notifyStatus('cc.batchLoaded', { n: items.length });
}

/** Map the chosen format to a real file extension (jpeg -> jpg). */
function extFor(format) {
  return format === 'webp' ? 'webp' : format === 'jpeg' ? 'jpg' : 'png';
}

function encodeCanvas(canvas, mime, quality) {
  return new Promise((resolve, reject) => canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error(t('err.encode'))), mime, quality));
}

async function encodeWithSizeTarget(canvas, mime, quality, targetKB, onProgress = () => {}) {
  const targetBytes = Number(targetKB) * 1024;
  if (!Number.isFinite(targetBytes) || targetBytes <= 0) return { blob: await encodeCanvas(canvas, mime, quality), reached: true, quality: Math.round(quality * 100) };
  let blob = await encodeCanvas(canvas, mime, quality);
  if (blob.size <= targetBytes) return { blob, reached: true, quality: Math.round(quality * 100) };

  const minQuality = 0.1;
  let lowBlob = await encodeCanvas(canvas, mime, minQuality);
  if (lowBlob.size > targetBytes) return { blob: lowBlob, reached: false, quality: 10 };
  let best = lowBlob;
  let low = minQuality, high = quality;
  for (let attempt = 0; attempt < 6; attempt++) {
    onProgress(65 + Math.round((attempt / 6) * 25));
    const mid = (low + high) / 2;
    const candidate = await encodeCanvas(canvas, mime, mid);
    if (candidate.size <= targetBytes) { best = candidate; low = mid; }
    else high = mid;
  }
  return { blob: best, reached: true, quality: Math.round(low * 100) };
}

/* ---------------------------------------------------------- compress (client-side canvas) */
async function compressRender() {
  if (!state.bitmap) return;
  const renderId = state.renderId = (state.renderId || 0) + 1;
  state.outBlob = null;
  $('#downloadBtn').classList.add('hidden');
  state.busy = true;
  state.history?.refresh();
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

    const target = await encodeWithSizeTarget(cv, mime, quality, s.targetKB, setProgress);
    if (renderId !== state.renderId) return;
    const blob = target.blob;
    if (state.outUrl) URL.revokeObjectURL(state.outUrl);
    state.outBlob = blob;
    state.outUrl = URL.createObjectURL(blob);
    $('#resultImg').src = state.outUrl;
    document.getElementById('resultSize').textContent = sizeBadge(blob.size, drawW, drawH);
    document.getElementById('compareSlider').classList.remove('hidden');
    document.getElementById('downloadBtn').classList.remove('hidden');

    const saving = ((state.origFile.size - blob.size) / state.origFile.size * 100);
    { const _sl = document.getElementById('savingLabel'); if (_sl) _sl.textContent = t('cc.saving', { pct: Math.round(saving) }); }

    const ms = Math.round(performance.now() - t0);
    if (Number(s.targetKB) > 0) {
      setStatus(target.reached ? 'cc.targetReached' : 'cc.targetMissed', {
        target: s.targetKB, size: (blob.size / 1024).toFixed(0), quality: target.quality,
      });
    } else setStatus('cc.done', { ms });
    setProgress(100);

  } catch (err) {
    console.error(err);
    setStatus('status.error');
    toast(err.message || t('err.failed'), 'err');
  } finally {
    state.busy = false;
    state.history?.refresh();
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
  const quality = s.quality / 100;

  const target = await encodeWithSizeTarget(cv, mime, quality, s.targetKB, onProgress);
  const blobUrl = URL.createObjectURL(target.blob);
  const ext = s.format === 'webp' ? 'webp' : 'jpg';
  return {
    blobUrl,
    downloadName: item.name.replace(/\.[a-z]+$/i, '') + '-compressed.' + ext,
    warning: Number(s.targetKB) > 0 && !target.reached
      ? t('cc.targetBatchMissed', { target: s.targetKB, size: (target.blob.size / 1024).toFixed(0) })
      : null,
  };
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
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

/* ---------------------------------------------------------- settings */
/* ---------------------------------------------------------- keyboard shortcuts */
window.addEventListener('keydown', (e) => {
  if (e.target.tagName === 'INPUT' && e.target.type === 'text') return;
  if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); compressRender(); }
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

/* Draggable before/after compare: the result image is the base layer; the original
   is overlaid on the left and clipped to the slider position via the --pos CSS var. */
function setupCompareSlider() {
  const slider = $('#compareSlider');
  const range = $('#compareRange');
  if (!slider || !range) return;
  const apply = () => slider.style.setProperty('--pos', range.value + '%');
  range.addEventListener('input', apply);
  apply();
}

/* ---------------------------------------------------------- boot */
async function boot() {
  mountSkeleton();
  const { tool } = await bootChromeAndRegistry('compress');
  state.tool = tool || null;

  state.settings = buildSettings(tool);

  // renderControls(container, schema, values, opts) — the old call passed
  // (schema, container, values, callback) and threw "schema is not iterable" at boot.
  state.controls = renderControls($('#sideControls'), state.tool?.settings || [], state.settings, {
    onChange: (key, val) => {
      state.settings[key] = val;
      store.setToolSetting('compress', key, val);
      if (key === 'format') showFormatRecommendation(state.bitmap);
      scheduleRender(compressRender);
    },
  });

  state.history = createSettingsHistory({ state, toolId: 'compress', render: compressRender, scheduleRender });
  state.history.reset();

  wireImageInput({ onFiles: loadFiles, onError: reportLoadError });

  $('#runBtn').addEventListener('click', compressRender);
  $('#downloadBtn').addEventListener('click', download);
  $('#resetBtn').addEventListener('click', () => {
    for (const setting of state.tool?.settings || []) {
      state.controls.setValue(setting.key, setting.default);
      store.setToolSetting('compress', setting.key, setting.default);
    }
    state.history?.record();
    if (state.bitmap) {
      showFormatRecommendation(state.bitmap);
      compressRender();
    }
  });

  // Format recommendation: one click applies the suggested WebP format (plan 4.2).
  $('#formatRecApply').addEventListener('click', () => {
    if (!state.controls) return;
    state.controls.setValue('format', 'webp');
    store.setToolSetting('compress', 'format', 'webp');
    showFormatRecommendation(state.bitmap);
    scheduleRender(compressRender);
  });

  // Batch queue (the page rendered these controls but nothing was ever bound to them)
  wireBatchButtons({
    onRun: async () => {
      batch.mode = 'compress';
      batch.processFn = processBatchItem;
      batch.onProgress = (item) => {
        renderBatchGrid($('#batchGrid'), { ext: extFor(state.settings.format) });
        const line = document.getElementById('batchProgress');
        if (line) line.textContent = item.name;
      };
      batch.onComplete = (ok, total) => {
        const line = document.getElementById('batchProgress');
        if (line) line.textContent = t('cc.batchDone', { ok, total });
        document.getElementById('batchZipBtn')?.classList.toggle('hidden', !ok);
        renderBatchGrid($('#batchGrid'), { ext: extFor(state.settings.format) });
      };
      await runBatch();
    },
    onZip: () => { void downloadBatchZip('compressed-images.zip').catch(reportLoadError); },
  });

  setupCompareSlider();
  clearSkeleton();
}

boot().catch(bootError);

