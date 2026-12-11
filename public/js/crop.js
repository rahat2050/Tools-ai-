/* Tools AI — Image Crop tool page (100% client-side) */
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
  aspectLocked: false,
  aspectRatio: null, // width/height
  controlRefs: null,
};

function clamp(v, min, max) { return Math.max(min, Math.min(max, v)); }

function syncControls() {
  if (!state.controlRefs || !state.settings) return;
  for (const k of ['left', 'top', 'right', 'bottom', 'format', 'quality']) {
    state.controlRefs.setValue(k, state.settings[k]);
  }
}

/* ---------------------------------------------------------- crop overlay */
function updateCropOverlay() {
  const overlay = document.getElementById('cropOverlay');
  const box = document.getElementById('cropBox');
  const img = document.getElementById('originalImg');
  if (!overlay || !box || !img || !img.clientWidth || !img.clientHeight) return;

  const w = img.clientWidth;
  const h = img.clientHeight;
  overlay.style.width = w + 'px';
  overlay.style.height = h + 'px';

  const s = state.settings;
  const left = clamp(s.left, 0, 100) / 100 * w;
  const top = clamp(s.top, 0, 100) / 100 * h;
  const right = clamp(s.right, 0, 100) / 100 * w;
  const bottom = clamp(s.bottom, 0, 100) / 100 * h;

  const bw = Math.max(0, right - left);
  const bh = Math.max(0, bottom - top);

  box.style.left = left + 'px';
  box.style.top = top + 'px';
  box.style.width = bw + 'px';
  box.style.height = bh + 'px';

  const st = document.getElementById('cropShadeTop');
  const sl = document.getElementById('cropShadeLeft');
  const sr = document.getElementById('cropShadeRight');
  const sb = document.getElementById('cropShadeBottom');
  if (st) { st.style.height = top + 'px'; }
  if (sl) { sl.style.top = top + 'px'; sl.style.height = bh + 'px'; sl.style.width = left + 'px'; }
  if (sr) { sr.style.top = top + 'px'; sr.style.height = bh + 'px'; sr.style.left = (left + bw) + 'px'; }
  if (sb) { sb.style.height = Math.max(0, h - bottom) + 'px'; }
}

function getImageRect() {
  const img = document.getElementById('originalImg');
  if (!img) return null;
  return img.getBoundingClientRect();
}

function setCropFromPixels(pxLeft, pxTop, pxRight, pxBottom) {
  const img = document.getElementById('originalImg');
  if (!img || !img.clientWidth || !img.clientHeight) return;
  const w = img.clientWidth;
  const h = img.clientHeight;
  const minSizePx = 20;

  let l = clamp(pxLeft, 0, w - minSizePx);
  let t = clamp(pxTop, 0, h - minSizePx);
  let r = clamp(pxRight, minSizePx, w);
  let b = clamp(pxBottom, minSizePx, h);

  if (r - l < minSizePx) r = clamp(l + minSizePx, 0, w);
  if (b - t < minSizePx) b = clamp(t + minSizePx, 0, h);

  // enforce aspect ratio if locked
  if (state.aspectLocked && state.aspectRatio) {
    const target = state.aspectRatio; // w/h
    let bw = r - l;
    let bh = b - t;
    // fit box to aspect ratio around center
    if (bw / bh > target) {
      bw = bh * target;
    } else {
      bh = bw / target;
    }
    // keep center
    const cx = (l + r) / 2;
    const cy = (t + b) / 2;
    l = cx - bw / 2;
    r = cx + bw / 2;
    t = cy - bh / 2;
    b = cy + bh / 2;
    // clamp inside
    if (l < 0) { r -= l; l = 0; }
    if (t < 0) { b -= t; t = 0; }
    if (r > w) { l -= (r - w); r = w; }
    if (b > h) { t -= (b - h); b = h; }
    l = clamp(l, 0, w); t = clamp(t, 0, h); r = clamp(r, 0, w); b = clamp(b, 0, h);
  }

  state.settings.left = +(l / w * 100).toFixed(2);
  state.settings.top = +(t / h * 100).toFixed(2);
  state.settings.right = +(r / w * 100).toFixed(2);
  state.settings.bottom = +(b / h * 100).toFixed(2);
  syncControls();
  updateCropOverlay();
}

function initCropOverlay() {
  const overlay = document.getElementById('cropOverlay');
  const box = document.getElementById('cropBox');
  if (!overlay || !box) return;

  let drag = null;

  function getLocalPoint(clientX, clientY) {
    const rect = getImageRect();
    if (!rect) return { x: 0, y: 0 };
    return { x: clientX - rect.left, y: clientY - rect.top, w: rect.width, h: rect.height };
  }

  function onPointerDown(e) {
    if (!state.bitmap) return;
    const target = e.target;
    const handle = target.closest?.('.crop-handle')?.dataset?.handle || null;
    const p = getLocalPoint(e.clientX, e.clientY);
    const s = state.settings;
    const rect = getImageRect();
    if (!rect) return;
    const cur = {
      l: s.left / 100 * rect.width,
      t: s.top / 100 * rect.height,
      r: s.right / 100 * rect.width,
      b: s.bottom / 100 * rect.height,
    };
    drag = {
      mode: handle || 'move',
      startX: p.x,
      startY: p.y,
      orig: cur,
      pointerId: e.pointerId,
    };
    overlay.setPointerCapture?.(e.pointerId);
    e.preventDefault();
  }

  function onPointerMove(e) {
    if (!drag) return;
    const p = getLocalPoint(e.clientX, e.clientY);
    const dx = p.x - drag.startX;
    const dy = p.y - drag.startY;
    let { l, t, r, b } = drag.orig;
    const mode = drag.mode;

    if (mode === 'move') {
      const bw = r - l;
      const bh = b - t;
      l = clamp(l + dx, 0, p.w - bw);
      t = clamp(t + dy, 0, p.h - bh);
      r = l + bw;
      b = t + bh;
      setCropFromPixels(l, t, r, b);
      return;
    }

    if (mode.includes('w')) l = l + dx;
    if (mode.includes('e')) r = r + dx;
    if (mode.includes('n')) t = t + dy;
    if (mode.includes('s')) b = b + dy;

    // normalize
    if (l > r - 10) l = r - 10;
    if (t > b - 10) t = b - 10;

    // aspect lock on corner/edge drags
    if (state.aspectLocked && state.aspectRatio) {
      const ratio = state.aspectRatio;
      const bw = r - l;
      const bh = b - t;
      if (mode === 'e' || mode === 'w') {
        const newBh = bw / ratio;
        const cy = (drag.orig.t + drag.orig.b) / 2;
        t = cy - newBh / 2;
        b = cy + newBh / 2;
      } else if (mode === 'n' || mode === 's') {
        const newBw = bh * ratio;
        const cx = (drag.orig.l + drag.orig.r) / 2;
        l = cx - newBw / 2;
        r = cx + newBw / 2;
      } else {
        // corner: adjust height to match width
        if (Math.abs(dx) > Math.abs(dy)) {
          const newBh = (r - l) / ratio;
          if (mode.includes('n')) t = b - newBh; else b = t + newBh;
        } else {
          const newBw = (b - t) * ratio;
          if (mode.includes('w')) l = r - newBw; else r = l + newBw;
        }
      }
    }

    setCropFromPixels(l, t, r, b);
  }

  function onPointerUp(e) {
    if (!drag) return;
    drag = null;
    // apply crop after drag ends
    scheduleCrop();
  }

  overlay.addEventListener('pointerdown', onPointerDown);
  overlay.addEventListener('pointermove', onPointerMove);
  overlay.addEventListener('pointerup', onPointerUp);
  overlay.addEventListener('pointercancel', onPointerUp);
}

/* ---------------------------------------------------------- load file */
async function loadFile(file) {
  setProgress(0);
  setStatus('cr.loading');
  const bitmap = await createImageBitmap(file);
  state.bitmap = bitmap;
  state.origFile = file;
  if (state.origUrl) URL.revokeObjectURL(state.origUrl);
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

  // Reset crop to full image
  state.aspectLocked = false;
  state.aspectRatio = null;
  state.settings.left = 0;
  state.settings.top = 0;
  state.settings.right = 100;
  state.settings.bottom = 100;
  syncControls();
  // wait for image layout
  requestAnimationFrame(() => {
    updateCropOverlay();
    crop();
  });
}

async function loadFiles(fileList) {
  const files = Array.from(fileList || []);
  if (files.length === 1) {
    $('#batchPanel').classList.add('hidden');
    $('#dropzone').classList.remove('hidden');
    await loadFile(files[0]);
    return;
  }
  const items = await loadBatchFiles(files, () => {
    renderBatchGrid($('#batchGrid'), { ext: 'png' });
  });
  if (!items.length) return;
  $('#dropzone').classList.add('hidden');
  $('#workspace').classList.add('hidden');
  $('#batchPanel').classList.remove('hidden');
  renderBatchGrid($('#batchGrid'), { ext: 'png' });
  setStatus('cr.batchLoaded', { n: items.length });
  toast(t('cr.batchLoaded', { n: items.length }), 'ok');
}

/* ---------------------------------------------------------- crop (canvas) */
let cropTimer = null;
function scheduleCrop() {
  if (cropTimer) clearTimeout(cropTimer);
  cropTimer = setTimeout(() => { if (state.bitmap) crop(); }, 120);
}

async function crop() {
  if (!state.bitmap) return;
  if (state.busy) { state.rerunPending = true; return; }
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

    const left = clamp(Number(s.left), 0, 99.9) / 100;
    const top = clamp(Number(s.top), 0, 99.9) / 100;
    const right = clamp(Number(s.right), left + 0.1, 100) / 100;
    const bottom = clamp(Number(s.bottom), top + 0.1, 100) / 100;

    const outW = Math.max(1, Math.round(w * (right - left)));
    const outH = Math.max(1, Math.round(h * (bottom - top)));

    const cv = document.createElement('canvas');
    cv.width = outW;
    cv.height = outH;
    const ctx = cv.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(state.bitmap, left * w, top * h, outW, outH, 0, 0, outW, outH);
    setProgress(70);

    const mime = s.format === 'webp' ? 'image/webp' : (s.format === 'jpeg' ? 'image/jpeg' : 'image/png');
    const quality = (s.format === 'jpeg' || s.format === 'webp') ? (Number(s.quality) / 100) : undefined;

    const blob = await canvasToBlob(cv, mime, quality);
    if (!blob) return;
    if (state.outUrl) URL.revokeObjectURL(state.outUrl);
    state.outBlob = blob;
    state.outUrl = URL.createObjectURL(blob);
    $('#resultImg').src = state.outUrl;
    document.getElementById('resultSize').textContent = formatBytes(blob.size);
    document.getElementById('viewResult').classList.remove('hidden');
    document.getElementById('downloadBtn').classList.remove('hidden');
    const _cb = document.getElementById('copyBtn'); if (_cb) _cb.classList.remove('hidden');

    const saving = state.origFile ? ((state.origFile.size - blob.size) / state.origFile.size * 100) : 0;
    const savingLabel = document.getElementById('savingLabel');
    if (savingLabel) savingLabel.textContent = t('cr.saving', { pct: Math.round(saving) }) + ` • ${outW}×${outH}px`;

    setStatus('cr.done');
    setProgress(100);
  } catch (err) {
    console.error(err);
    setStatus('error');
    toast(err.message || 'Crop failed', 'err');
  } finally {
    state.busy = false;
    $('#runBtn').disabled = false;
    if (state.rerunPending) {
      state.rerunPending = false;
      setTimeout(() => crop(), 0);
    }
  }
}

/* ---------------------------------------------------------- batch processing */
async function processBatchItem(item, onProgress) {
  const s = state.settings;
  const w = item.bitmap.width;
  const h = item.bitmap.height;
  const left = clamp(Number(s.left), 0, 99.9) / 100;
  const top = clamp(Number(s.top), 0, 99.9) / 100;
  const right = clamp(Number(s.right), left + 0.1, 100) / 100;
  const bottom = clamp(Number(s.bottom), top + 0.1, 100) / 100;
  const outW = Math.max(1, Math.round(w * (right - left)));
  const outH = Math.max(1, Math.round(h * (bottom - top)));

  const cv = document.createElement('canvas');
  cv.width = outW;
  cv.height = outH;
  const ctx = cv.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(item.bitmap, left * w, top * h, outW, outH, 0, 0, outW, outH);
  onProgress(30);

  const mime = s.format === 'webp' ? 'image/webp' : (s.format === 'jpeg' ? 'image/jpeg' : 'image/png');
  const quality = (s.format === 'jpeg' || s.format === 'webp') ? (Number(s.quality) / 100) : undefined;

  return new Promise((resolve) => {
    cv.toBlob((blob) => {
      const blobUrl = URL.createObjectURL(blob);
      const ext = s.format === 'webp' ? 'webp' : (s.format === 'jpeg' ? 'jpg' : 'png');
      resolve({
        blobUrl,
        downloadName: item.name.replace(/\.[a-z]+$/i, '') + '-cropped.' + ext,
      });
    }, mime, quality);
  });
}

/* ---------------------------------------------------------- download */
function download() {
  if (!state.outBlob) return;
  const ext = state.settings.format === 'webp' ? 'webp' : (state.settings.format === 'jpeg' ? 'jpg' : 'png');
  downloadBlob(state.outBlob, 'cropped-' + Date.now() + '.' + ext);
}

/* ---------------------------------------------------------- aspect ratio presets */
function applyAspect(ratioName, ratioW, ratioH) {
  if (!state.bitmap) return;
  state.aspectLocked = true;
  state.aspectRatio = ratioW / ratioH;
  const w = state.bitmap.width;
  const h = state.bitmap.height;
  const imgRatio = w / h;
  const targetRatio = ratioW / ratioH;
  let cropW, cropH;
  if (imgRatio > targetRatio) {
    cropH = h;
    cropW = h * targetRatio;
  } else {
    cropW = w;
    cropH = w / targetRatio;
  }
  const left = (w - cropW) / 2 / w * 100;
  const top = (h - cropH) / 2 / h * 100;
  state.settings.left = +left.toFixed(2);
  state.settings.top = +top.toFixed(2);
  state.settings.right = +((left + cropW / w * 100)).toFixed(2);
  state.settings.bottom = +((top + cropH / h * 100)).toFixed(2);
  syncControls();
  updateCropOverlay();
  crop();
}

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
  const tool = state.registry.tools.find(t => t.id === 'crop');
  state.tool = tool || null;
  document.getElementById('toolName').textContent = (tool ? pick(tool, 'name') : '') || 'Image Crop';
  document.getElementById('toolDesc').textContent = (tool ? pick(tool, 'description') : '') || '';
  document.title = `${(tool ? pick(tool, 'name') : '') || 'Image Crop'} — ${t('nav.tools')}`;

  state.settings = {
    left: 0,
    top: 0,
    right: 100,
    bottom: 100,
    format: 'png',
    quality: 92,
  };

  state.controlRefs = renderControls($('#sideControls'), state.tool?.settings || [], state.settings, { onChange: (key, val) => {
    state.settings[key] = val;
    // keep crop box within bounds
    if (key === 'left' && state.settings.left >= state.settings.right) state.settings.left = state.settings.right - 1;
    if (key === 'top' && state.settings.top >= state.settings.bottom) state.settings.top = state.settings.bottom - 1;
    if (key === 'right' && state.settings.right <= state.settings.left) state.settings.right = state.settings.left + 1;
    if (key === 'bottom' && state.settings.bottom <= state.settings.top) state.settings.bottom = state.settings.top + 1;
    if (state.aspectLocked && state.aspectRatio && ['left','top','right','bottom'].includes(key)) {
      // when manually adjusting with aspect lock, reset lock (manual override)
      // simpler: keep lock off for manual slider tweaks
    }
    updateCropOverlay();
    if (state.debounceTimer) clearTimeout(state.debounceTimer);
    state.debounceTimer = setTimeout(() => { if (state.bitmap) crop(); }, 250);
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
    if (e.dataTransfer.files[0]) loadFiles(e.dataTransfer.files);
  });

  $('#runBtn').addEventListener('click', crop);
  $('#downloadBtn').addEventListener('click', download);
  $('#resetBtn').addEventListener('click', () => {
    state.aspectLocked = false;
    state.aspectRatio = null;
    state.settings = { left: 0, top: 0, right: 100, bottom: 100, format: 'png', quality: 92 };
    syncControls();
    updateCropOverlay();
    if (state.bitmap) crop();
  });

  // Aspect ratio preset buttons
  const presets = [
    { name: 'free', w: 1, h: 1, label: 'cr.preset.free' },
    { name: '1:1', w: 1, h: 1, label: 'cr.preset.square' },
    { name: '4:3', w: 4, h: 3, label: 'cr.preset.4x3' },
    { name: '3:2', w: 3, h: 2, label: 'cr.preset.3x2' },
    { name: '16:9', w: 16, h: 9, label: 'cr.preset.16x9' },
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
        state.aspectRatio = null;
        state.settings.left = 0; state.settings.top = 0; state.settings.right = 100; state.settings.bottom = 100;
        syncControls(); updateCropOverlay(); crop();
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
  $('#batchZipBtn').addEventListener('click', () => { downloadBatchZip('crop-batch.zip'); });

  initCropOverlay();
  window.addEventListener('resize', () => updateCropOverlay());

  const copyBtn = $('#copyBtn');
  if (copyBtn) copyBtn.addEventListener('click', () => {
    if (state.outBlob) copyBlobToClipboard(state.outBlob);
  });
}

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
