/* Tools AI — Image Crop tool page (100% client-side) */
import { t, pick, setLang, getLang } from './i18n.js';
import * as store from './store.js';
import { renderControls } from './controls.js';
import { batch, resetBatch, renderBatchGrid, runBatch, downloadBatchZip, loadBatchFiles, revokeBatchUrls } from './batch.js';
import { toast, setStatus, setProgress, sweepI18n, bootChrome, formatBytes } from './ui.js';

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
  aspectPreset: null,
  history: [],
  historyIndex: -1,
  drag: null,
};

/* ---------------------------------------------------------- ui helpers */
/** Status line + a toast, so a change is never silent. */
function notifyStatus(key, vars) {
  toast(setStatus(key, vars), 'ok');
}

/* ---------------------------------------------------------- load file */
async function loadFile(file, loadId) {
  const chosenPreset = state.aspectPreset;
  setProgress(0);
  setStatus('cr.loading');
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
  $('#cropEditorImg').src = state.origUrl;
  $('#resultImg').src = state.origUrl;
  document.getElementById('origSize').textContent = formatBytes(file.size);
  document.getElementById('resultSize').textContent = formatBytes(file.size);
  document.getElementById('viewOriginal').classList.remove('hidden');
  document.getElementById('workspace').classList.remove('hidden');
  document.getElementById('downloadBtn').classList.add('hidden');
  setStatus('status.idle');
  setProgress(100);

  // Reset crop to full image
  state.settings.left = 0;
  state.settings.top = 0;
  state.settings.right = 100;
  state.settings.bottom = 100;
  hydrateControls();
  state.history = [];
  state.historyIndex = -1;
  state.aspectPreset = null;
  updatePresetButtons();
  updateCropOverlay();
  announceCropSelection();
  recordHistory();
  if (chosenPreset) applyAspect(chosenPreset.name, chosenPreset.w, chosenPreset.h);
  else cropRender();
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
  setStatus('cr.batchLoaded', { n: items.length });
  notifyStatus('cr.batchLoaded', { n: items.length });
}


/* ---------------------------------------------------------- interactive crop + undo/redo */
function cropSnapshot() {
  return { settings: { ...state.settings }, aspectPreset: state.aspectPreset ? { ...state.aspectPreset } : null };
}
function recordHistory() {
  const snapshot = cropSnapshot();
  if (state.historyIndex >= 0 && JSON.stringify(state.history[state.historyIndex]) === JSON.stringify(snapshot)) return;
  state.history = state.history.slice(0, state.historyIndex + 1);
  state.history.push(snapshot);
  if (state.history.length > 60) state.history.shift();
  state.historyIndex = state.history.length - 1;
  updateHistoryButtons();
}
function updateHistoryButtons() {
  $('#undoBtn').disabled = state.busy || state.historyIndex <= 0;
  $('#redoBtn').disabled = state.busy || state.historyIndex < 0 || state.historyIndex >= state.history.length - 1;
}
function restoreHistory(index) {
  if (state.busy || index < 0 || index >= state.history.length || index === state.historyIndex) return;
  state.historyIndex = index;
  const snapshot = state.history[index];
  state.settings = { ...snapshot.settings };
  state.aspectPreset = snapshot.aspectPreset ? { ...snapshot.aspectPreset } : null;
  for (const [key, value] of Object.entries(state.settings)) store.setToolSetting('crop', key, value);
  hydrateControls();
  updatePresetButtons();
  updateCropOverlay();
  announceCropSelection();
  updateHistoryButtons();
  scheduleRender(cropRender);
}
function undo() { restoreHistory(state.historyIndex - 1); }
function redo() { restoreHistory(state.historyIndex + 1); }
function updateCropOverlay() {
  if (!state.settings) return;
  const left = Number(state.settings.left) || 0;
  const top = Number(state.settings.top) || 0;
  const right = Number(state.settings.right) || 100;
  const bottom = Number(state.settings.bottom) || 100;
  const selection = $('#cropSelection');
  selection.style.left = `${left}%`;
  selection.style.top = `${top}%`;
  selection.style.width = `${Math.max(0, right - left)}%`;
  selection.style.height = `${Math.max(0, bottom - top)}%`;
}
function announceCropSelection() {
  const { left, top, right, bottom } = state.settings;
  $('#cropSelectionStatus').textContent = t('cr.selection', { left: Math.round(left), top: Math.round(top), right: Math.round(right), bottom: Math.round(bottom) });
}
function setCropRect(rect, sync = true) {
  const minW = state.bitmap ? 100 / state.bitmap.width : 1;
  const minH = state.bitmap ? 100 / state.bitmap.height : 1;
  const left = Math.max(0, Math.min(100 - minW, rect.left));
  const top = Math.max(0, Math.min(100 - minH, rect.top));
  const right = Math.max(left + minW, Math.min(100, rect.right));
  const bottom = Math.max(top + minH, Math.min(100, rect.bottom));
  Object.assign(state.settings, { left, top, right, bottom });
  state.aspectPreset = null;
  updatePresetButtons();
  if (sync) for (const key of ['left', 'top', 'right', 'bottom']) state.controls?.setValue(key, Math.round(state.settings[key]));
  updateCropOverlay();
}
function pointInCropEditor(event) {
  const rect = $('#cropEditorImg').getBoundingClientRect();
  return { x: Math.max(0, Math.min(100, (event.clientX - rect.left) / rect.width * 100)), y: Math.max(0, Math.min(100, (event.clientY - rect.top) / rect.height * 100)) };
}
function bindCropEditor() {
  const editor = $('#cropEditor');
  editor.addEventListener('pointerdown', (event) => {
    if (!state.bitmap || state.busy || event.button !== 0) return;
    const p = pointInCropEditor(event);
    const rect = { left:Number(state.settings.left), top:Number(state.settings.top), right:Number(state.settings.right), bottom:Number(state.settings.bottom) };
    const target = event.target;
    const fullImage = rect.left <= 0 && rect.top <= 0 && rect.right >= 100 && rect.bottom >= 100;
    const mode = target.closest?.('#cropHandle') ? 'resize' : target.closest?.('#cropSelection') && !fullImage ? 'move' : 'new';
    state.drag = { pointerId:event.pointerId, mode, start:p, rect, changed:false };
    editor.setPointerCapture(event.pointerId);
    event.preventDefault();
    if (mode === 'new') setCropRect({ left:p.x, top:p.y, right:p.x, bottom:p.y });
  });
  editor.addEventListener('pointermove', (event) => {
    const drag = state.drag;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const p = pointInCropEditor(event);
    const dx = p.x - drag.start.x, dy = p.y - drag.start.y;
    if (Math.abs(dx) + Math.abs(dy) > 0.15) drag.changed = true;
    if (drag.mode === 'new') setCropRect({ left:Math.min(drag.start.x,p.x), top:Math.min(drag.start.y,p.y), right:Math.max(drag.start.x,p.x), bottom:Math.max(drag.start.y,p.y) });
    else if (drag.mode === 'move') {
      const w = drag.rect.right - drag.rect.left, h = drag.rect.bottom - drag.rect.top;
      const left = Math.max(0, Math.min(100 - w, drag.rect.left + dx));
      const top = Math.max(0, Math.min(100 - h, drag.rect.top + dy));
      setCropRect({ left, top, right:left+w, bottom:top+h });
    } else setCropRect({ ...drag.rect, right:Math.max(drag.rect.left,p.x), bottom:Math.max(drag.rect.top,p.y) });
  });
  const finish = (event) => {
    const drag = state.drag;
    if (!drag || drag.pointerId !== event.pointerId) return;
    state.drag = null;
    if (drag.changed) {
      for (const key of ['left','top','right','bottom']) state.settings[key] = Math.round(Number(state.settings[key]));
      for (const key of ['left','top','right','bottom']) store.setToolSetting('crop', key, state.settings[key]);
      updateCropOverlay();
      announceCropSelection();
      recordHistory();
      scheduleRender(cropRender);
    } else setCropRect(drag.rect);
  };
  editor.addEventListener('pointerup', finish);
  editor.addEventListener('pointercancel', finish);
  editor.addEventListener('keydown', (event) => {
    if (!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(event.key) || !state.bitmap || state.busy) return;
    event.preventDefault();
    const rect = { left:Number(state.settings.left), top:Number(state.settings.top), right:Number(state.settings.right), bottom:Number(state.settings.bottom) };
    const delta = event.shiftKey ? 5 : 1;
    if (event.key === 'ArrowLeft') { rect.left -= delta; rect.right -= delta; }
    if (event.key === 'ArrowRight') { rect.left += delta; rect.right += delta; }
    if (event.key === 'ArrowUp') { rect.top -= delta; rect.bottom -= delta; }
    if (event.key === 'ArrowDown') { rect.top += delta; rect.bottom += delta; }
    setCropRect(rect);
    for (const key of ['left','top','right','bottom']) { state.settings[key] = Math.round(state.settings[key]); store.setToolSetting('crop', key, state.settings[key]); }
    updateCropOverlay();
    announceCropSelection();
    recordHistory();
    scheduleRender(cropRender);
  });
}

/* ---------------------------------------------------------- crop (canvas) */
function cropRender() {
  if (!state.bitmap) return;
  const renderId = state.renderId = (state.renderId || 0) + 1;
  state.outBlob = null;
  $('#downloadBtn').classList.add('hidden');
  state.busy = true;
  updateHistoryButtons();
  $('#runBtn').disabled = true;
  setStatus('cr.cropping');
  setProgress(0);

  const t0 = performance.now();
  try {
    setProgress(30);
    const s = state.settings;
    const cv = renderToolCanvas(state.bitmap, s);
    const outW = cv.width, outH = cv.height;
    const mime = s.format === 'webp' ? 'image/webp' : (s.format === 'jpeg' ? 'image/jpeg' : 'image/png');
    const quality = s.format !== 'png' ? (s.quality / 100) : undefined;

    cv.toBlob((blob) => {
      if (renderId !== state.renderId) return;
      if (!blob) { setStatus('status.error'); toast(t('err.encode'), 'err'); return; }
      if (state.outUrl) URL.revokeObjectURL(state.outUrl);
      state.outBlob = blob;
      state.outUrl = URL.createObjectURL(blob);
      $('#resultImg').src = state.outUrl;
      document.getElementById('resultSize').textContent = formatBytes(blob.size);
      document.getElementById('viewResult').classList.remove('hidden');
      document.getElementById('downloadBtn').classList.remove('hidden');

      const saving = ((state.origFile.size - blob.size) / state.origFile.size * 100);
      { const _sl = document.getElementById('savingLabel'); if (_sl) _sl.textContent = t('cr.saving', { pct: Math.round(saving) }); }

      const dims = `${outW}×${outH}`;
      setStatus('cr.done', { ms: Math.round(performance.now() - t0), dims });
      setProgress(100);
    }, mime, quality);

  } catch (err) {
    console.error(err);
    setStatus('status.error');
    toast(err.message || t('err.failed'), 'err');
  } finally {
    state.busy = false;
    updateHistoryButtons();
    $('#runBtn').disabled = false;
  }
}

function renderToolCanvas(bitmap, s) {
  const w = bitmap.width;
  const h = bitmap.height;

  let sx, sy, outW, outH;
  if (state.aspectPreset) {
    const ratio = state.aspectPreset.w / state.aspectPreset.h;
    if (w / h > ratio) { outH = h; outW = Math.max(1, Math.min(w, Math.round(h * ratio))); }
    else { outW = w; outH = Math.max(1, Math.min(h, Math.round(w / ratio))); }
    sx = Math.floor((w - outW) / 2); sy = Math.floor((h - outH) / 2);
  } else {
    const left = Math.min(1 - 1 / w, Math.max(0, Number(s.left) / 100));
    const top = Math.min(1 - 1 / h, Math.max(0, Number(s.top) / 100));
    const right = Math.min(1, Math.max(left + 1 / w, Number(s.right) / 100));
    const bottom = Math.min(1, Math.max(top + 1 / h, Number(s.bottom) / 100));
    outW = Math.max(1, Math.round(w * (right - left)));
    outH = Math.max(1, Math.round(h * (bottom - top)));
    sx = left * w; sy = top * h;
  }

  const cv = document.createElement('canvas');
  cv.width = outW;
  cv.height = outH;
  const ctx = cv.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(bitmap,
    sx, sy, outW, outH,
    0, 0, outW, outH);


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
  a.download = 'cropped-' + Date.now() + '.' + ext;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

/* ---------------------------------------------------------- aspect ratio presets */
function updatePresetButtons() {
  for (const button of document.querySelectorAll('#presetRow button')) {
    const active = button.dataset.ratio === state.aspectPreset?.name;
    button.classList.toggle('active', active);
    button.setAttribute('aria-pressed', String(active));
  }
}
function applyAspect(ratioName, ratioW, ratioH) {
  state.aspectPreset = { name:ratioName, w:ratioW, h:ratioH };
  updatePresetButtons();
  if (!state.bitmap) {
    if (batch.items.length) document.getElementById('batchProgress').textContent = t('cr.presetBatch', { ratio:ratioName });
    return;
  }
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
  hydrateControls();
  updateCropOverlay();
  announceCropSelection();
  recordHistory();
  cropRender();
}

/* ---------------------------------------------------------- settings */
function hydrateControls() {
  if (!state.controls) return;
  for (const [key, value] of Object.entries(state.settings)) state.controls.setValue(key, value);
}

/* ---------------------------------------------------------- keyboard shortcuts */
window.addEventListener('keydown', (e) => {
  if (e.target.matches?.('input, select, textarea, [contenteditable="true"]')) return;
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); return; }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') { e.preventDefault(); redo(); return; }
  if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); cropRender(); }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); $('#downloadBtn').click(); }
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
  if (state.tool) Object.assign(state.settings, store.effectiveSettings(state.tool));

  // renderControls(container, schema, values, opts) — the old call passed
  // (schema, container, values, callback) and threw "schema is not iterable" at boot.
  state.controls = renderControls($('#sideControls'), state.tool?.settings || [], state.settings, {
    onChange: (key, val) => {
      state.settings[key] = val; store.setToolSetting('crop', key, val);
      if (['left', 'top', 'right', 'bottom'].includes(key)) { state.aspectPreset = null; updatePresetButtons(); }
      updateCropOverlay();
      recordHistory();
      scheduleRender(cropRender);
    },
  });


  for (const [name, w, h] of [['1:1',1,1], ['4:3',4,3], ['3:2',3,2], ['16:9',16,9]]) {
    const button = document.createElement('button');
    button.className = 'iconbtn'; button.type = 'button'; button.dataset.ratio = name;
    button.textContent = name; button.setAttribute('aria-pressed', 'false');
    button.addEventListener('click', () => applyAspect(name, w, h));
    document.getElementById('presetRow').appendChild(button);
  }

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

  $('#runBtn').addEventListener('click', cropRender);
  $('#downloadBtn').addEventListener('click', download);
  $('#undoBtn').addEventListener('click', undo);
  $('#redoBtn').addEventListener('click', redo);
  bindCropEditor();
  updateHistoryButtons();
  $('#resetBtn').addEventListener('click', () => {
    for (const setting of state.tool?.settings || []) {
      state.controls.setValue(setting.key, setting.default);
      store.setToolSetting('crop', setting.key, setting.default);
    }
    state.aspectPreset = null;
    updatePresetButtons();
    hydrateControls();
    updateCropOverlay();
    announceCropSelection();
    recordHistory();
    if (state.bitmap) cropRender();
  });

  // The rest of the sidebar is schema-driven, so only these two static selects
  // need explicit wiring. Every lookup is optional — a missing element cannot break boot.
  const on = (id, ev, fn) => document.getElementById(id)?.addEventListener(ev, fn);
  on('formatSelect', 'change', (e) => { state.settings.format = e.target.value; scheduleRender(cropRender); });
  on('maxDimSelect', 'change', (e) => { state.settings.maxDim = e.target.value; scheduleRender(cropRender); });
  hydrateControls();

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
      $('#batchZipBtn').classList.toggle('hidden', !ok);
      renderBatchGrid($('#batchGrid'), { ext: 'png' });
    };
    await runBatch();
  });

  $('#batchZipBtn').addEventListener('click', () => {
    void downloadBatchZip('crop-batch.zip').catch(reportLoadError);
  });
}

boot().catch((e) => { console.error(e); toast(t('err.loadTool'), 'err'); });
