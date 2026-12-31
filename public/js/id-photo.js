/* Tools AI — id-photo tool page. Extracted from the page's inline <script type="module">
   so it stops being blocked by the site CSP (script-src 'self'). */
import { ensureServerConsent } from './server-consent.js';
import { loadI18n, t, setLang, setTheme, pick } from './i18n.js';
import * as store from './store.js';
import { decodeImage } from './image-input.js';
import { batch, loadBatchFiles, renderBatchGrid, runBatch, downloadBatchZip } from './batch.js';
import { getTelemetryEnabled, recordTelemetry, recordInferMs, registerSW } from './store.js';
import { mountRocketProgress } from './rocket-progress.js';

mountRocketProgress();
const TOOL_ID = 'id-photo';
let toolDef = null;

async function loadRegistry() {
  try {
    const registry = await store.getRegistry();
    toolDef = registry.tools.find(t => t.id === TOOL_ID);
    if (toolDef) {
      document.getElementById('toolName').textContent = pick(toolDef, 'name');
      document.getElementById('toolDesc').textContent = pick(toolDef, 'description');
      hydrateDefaults(toolDef.settings || []);
      renderSettings(toolDef.settings || []);
    }
  } catch (e) {
    console.error('registry load failed', e);
  }
}

function renderSettings(settings) {
  const side = document.getElementById('sideControls');
  side.innerHTML = '';
  const saved = store.effectiveSettings(toolDef);
  for (const s of settings) {
    const wrap = document.createElement('div');
    wrap.className = 'ctl';
    const lbl = document.createElement('label');
    lbl.textContent = pick(s, 'label');
    lbl.style.display = 'block';
    lbl.style.fontSize = '12.5px';
    lbl.style.marginBottom = '4px';
    wrap.appendChild(lbl);
    let input;
    if (s.type === 'select') {
      input = document.createElement('select');
      input.className = 'sel';
      for (const o of s.options) {
        const oe = document.createElement('option');
        oe.value = o.value;
        oe.textContent = pick(o, 'label');
        input.appendChild(oe);
      }
      input.value = saved[s.key];
    } else if (s.type === 'slider') {
      input = document.createElement('input');
      input.type = 'range';
      input.min = s.min;
      input.max = s.max;
      input.step = s.step;
      input.value = saved[s.key];
    } else if (s.type === 'toggle') {
      input = document.createElement('input');
      input.type = 'checkbox';
      input.checked = saved[s.key] === true || saved[s.key] === 'true';
      input.style.width = 'unset';
      input.style.marginLeft = '0';
    }
    input.id = 'setting-' + s.key;
    lbl.htmlFor = input.id;
    input.addEventListener(input.type === 'range' ? 'input' : 'change', () => {
      const value = input.type === 'checkbox' ? input.checked : input.type === 'range' ? Number(input.value) : input.value;
      store.setToolSetting(TOOL_ID, s.key, value);
      if (resultBlob) { downloadBtn.classList.add('hidden'); statusLine.textContent = t('ai.settingsChanged'); }
    });
    wrap.appendChild(input);
    side.appendChild(wrap);
  }
}

// Filled from the registry schema; build-time literals are the fallback so the page
// still works if /api/tools is unreachable.
const defaults = {};
function hydrateDefaults(settings) {
  for (const s of settings || []) defaults[s.key] = s.default;
  if (!Object.keys(defaults).length) {
    Object.assign(defaults, { idType: 'passport-us', bgColor: 'white', printSheet: false, format: 'png', quality: 92 });
  }
}
function getSettings() {
  const s = {};
  for (const k of Object.keys(defaults)) {
    const el = document.getElementById('setting-' + k);
    if (el) {
      if (el.type === 'checkbox') s[k] = el.checked;
      else s[k] = el.value;
    } else {
      s[k] = defaults[k];
    }
  }
  return s;
}

// ID photo sizes (width x height in mm at 300 DPI => px)
const ID_SIZES = {
  'passport-us':   { w: 600, h: 600, label: '2×2 in (51×51 mm)' },
  'passport-intl': { w: 413, h: 531, label: '35×45 mm' },
  'india-passport':{ w: 413, h: 413, label: '35×35 mm' },
  'visa':          { w: 591, h: 591, label: '50×50 mm' },
};

// Background colors
const BG_COLORS = {
  'white':   '#ffffff',
  'lightblue': '#e6f3ff',
  'gray':    '#e0e0e0',
};

// DPI for print calculations
const DPI = 300;
const MM_TO_IN = 0.0393701;

let originalBlob = null;
let cutoutBlob = null;   // transparent cutout from remove-bg
let resultBlob = null;   // composited ID photo
let sheetBlob = null;    // print sheet

// --- File handling ---
const dropzone = document.getElementById('dropzone');
const fileInput = document.getElementById('fileInput');
const workspace = document.getElementById('workspace');
const runBtn = document.getElementById('runBtn');
const downloadBtn = document.getElementById('downloadBtn');
const statusLine = document.getElementById('statusLine');
const progress = document.getElementById('progress');
const progressBar = progress.querySelector('div');

dropzone.onclick = () => fileInput.click();
dropzone.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fileInput.click(); } };
fileInput.onchange = (e) => { const files = Array.from(e.target.files || []); e.target.value = ''; if (files.length > 1) void loadBatchQueue(files); else if (files[0]) void loadFile(files[0]); };
dropzone.ondragover = (e) => { e.preventDefault(); dropzone.style.borderColor = 'var(--accent)'; };
dropzone.ondragleave = () => { dropzone.style.borderColor = ''; };
dropzone.ondrop = (e) => {
  e.preventDefault();
  dropzone.style.borderColor = '';
  const files = Array.from(e.dataTransfer.files || []);
  if (files.length > 1) void loadBatchQueue(files); else if (files[0]) void loadFile(files[0]);
};

window.addEventListener('paste', e => {
  if (e.target?.closest?.('input, textarea, [contenteditable="true"]')) return;
  const item = Array.from(e.clipboardData?.items || []).find(i => /^image\/(png|jpeg|webp)$/.test(i.type));
  const file = item?.getAsFile();
  if (file) void loadFile(file);
});
let uploadId = 0;
const previewUrls = [];
function clearPreviews() {
  for (const url of previewUrls.splice(0)) URL.revokeObjectURL(url);
  for (const id of ['cutoutPreview', 'resultPreview', 'sheetPreview']) document.getElementById(id).replaceChildren();
}
function showPreview(id, blob, altKey) {
  const container = document.getElementById(id);
  container.replaceChildren();
  const image = document.createElement('img');
  const url = URL.createObjectURL(blob); previewUrls.push(url);
  image.src = url; image.alt = t(altKey); image.style.maxWidth = '100%';
  container.appendChild(image);
}
window.addEventListener('pagehide', clearPreviews);

async function loadFile(file) {
  if (runBtn.disabled) { toast(t('ai.wait'), 'err'); return; }
  const id = ++uploadId;
  if (!/^image\/(png|jpeg|webp)$/.test(file.type)) { toast(t('batch.readError'), 'err'); return; }
  try {
    const bitmap = await decodeImage(file);
    const tooBig = bitmap.width * bitmap.height > 40_000_000;
    bitmap.close?.();
    if (id !== uploadId) return;
    if (tooBig) { toast(t('rb.fileTooBig'), 'err'); return; }
  } catch { if (id === uploadId) toast(t('batch.readError'), 'err'); return; }
  originalBlob = file;
  workspace.classList.remove('hidden');
  document.getElementById('viewTabs').classList.add('hidden');
  downloadBtn.classList.add('hidden');
  cutoutBlob = resultBlob = sheetBlob = null;
  clearPreviews();
  progressBar.style.width = '0%';
  progressBar.parentElement.setAttribute('aria-valuenow', '0');
  statusLine.textContent = t('ai.readyId');
}

async function loadBatchQueue(files) {
  const items = await loadBatchFiles(files);
  if (!items.length) return;
  batch.mode = 'id-photo';
  document.getElementById('batchPanel').classList.remove('hidden');
  document.getElementById('batchProgress').textContent = '';
  document.getElementById('batchZipBtn').classList.add('hidden');
  renderBatchGrid(document.getElementById('batchGrid'), { ext: getSettings().format === 'jpeg' ? 'jpg' : 'png' });
}

async function processIdPhotoBatchItem(item) {
  const s = getSettings();
  const bitmap = item.bitmap || await decodeImage(item.file);
  const maxDim = 1024;
  const scale = Math.min(1, maxDim / Math.max(bitmap.width, bitmap.height));
  const w = Math.max(1, Math.round(bitmap.width * scale));
  const h = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(bitmap, 0, 0, w, h);
  const rgba = ctx.getImageData(0, 0, w, h).data;
  const qs = new URLSearchParams({
    w: String(w), h: String(h), threshold: s.threshold ?? 0.5,
    feather: s.feather ?? 0.08, gamma: s.gamma ?? 1, matting: '1', decontaminate: '1',
  });
  const response = await fetch('/api/infer/remove-bg?' + qs.toString(), {
    method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: rgba,
  });
  if (!response.ok) {
    const err = await response.json().catch(() => ({}));
    throw new Error(err.error || `HTTP ${response.status}`);
  }
  if (!(response.headers.get('content-type') || '').includes('image/png')) throw new Error('Unexpected server response');
  const cutout = await response.blob();
  const photoCanvas = await composeIdPhoto(cutout, s.idType, s.bgColor);
  if (!photoCanvas) throw new Error('Unable to decode cutout image');
  const output = await encodeCanvas(photoCanvas, s);
  const stem = item.name.replace(/\\.[a-z0-9]+$/i, '') || 'image';
  return { blobUrl: URL.createObjectURL(output), downloadName: `${stem}-id-photo.${s.format === 'jpeg' ? 'jpg' : 'png'}` };
}

function setupBatchControls() {
  const run = document.getElementById('batchRunBtn');
  const zip = document.getElementById('batchZipBtn');
  run.addEventListener('click', async () => {
    if (!batch.items.length || !ensureServerConsent()) { if (batch.items.length) statusLine.textContent = t('privacy.cancelled'); return; }
    batch.processFn = processIdPhotoBatchItem;
    batch.onProgress = (item, pct) => {
      document.getElementById('batchProgress').textContent = `${item.name}: ${t('batch.status.processing')} ${pct}%`;
      renderBatchGrid(document.getElementById('batchGrid'), { ext: getSettings().format === 'jpeg' ? 'jpg' : 'png' });
    };
    batch.onComplete = (done, total) => {
      document.getElementById('batchProgress').textContent = t('batch.complete', { done, total });
      zip.classList.toggle('hidden', done === 0);
      renderBatchGrid(document.getElementById('batchGrid'), { ext: getSettings().format === 'jpeg' ? 'jpg' : 'png' });
    };
    await runBatch();
  });
  zip.addEventListener('click', () => void downloadBatchZip('id-photos.zip').catch(e => toast(t('ai.error', { msg: e.message }), 'err')));
}
setupBatchControls();

async function toast(msg, kind) {
  const box = document.getElementById('toasts');
  const el = document.createElement('div');
  el.className = 'toast' + (kind ? ' ' + kind : '');
  el.textContent = msg;
  el.setAttribute('role', 'alert');
  el.setAttribute('aria-live', 'polite');
  box.appendChild(el);
  setTimeout(() => el.remove(), 3200);
}

let currentView = 'result';
function setView(v) {
  currentView = v;
  document.getElementById('viewCutout').classList.add('hidden');
  document.getElementById('viewResult').classList.add('hidden');
  document.getElementById('viewSheet').classList.add('hidden');
  for (const b of document.querySelectorAll('#viewTabs button')) {
    const active = b.dataset.view === v; b.classList.toggle('active', active); b.setAttribute('aria-pressed', String(active));
  }
  downloadBtn.textContent = t(v === 'sheet' ? 'ai.downloadSheet' : 'ai.downloadPhoto');
  document.getElementById('view' + v.charAt(0).toUpperCase() + v.slice(1)).classList.remove('hidden');
}

// --- Background removal via server ---
async function removeBackground(bitmap) {
  // Resize to max 1024px for inference
  const maxDim = 1024;
  let { width: w, height: h } = bitmap;
  const scale = Math.min(1, maxDim / Math.max(w, h));
  if (scale < 1) { w = Math.max(1, Math.round(w * scale)); h = Math.max(1, Math.round(h * scale)); }
  const cv = document.createElement('canvas');
  cv.width = w; cv.height = h;
  const ctx = cv.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(bitmap, 0, 0, w, h);
  const rgba = ctx.getImageData(0, 0, w, h).data;

  const s = getSettings();
  const qs = new URLSearchParams({
    w: String(w), h: String(h),
    threshold: s.threshold ?? 0.5,
    feather: s.feather ?? 0.08,
    gamma: s.gamma ?? 1,
    matting: '1',
    decontaminate: '1',
  });

  const res = await fetch('/api/infer/remove-bg?' + qs.toString(), {
    method: 'POST',
    headers: { 'Content-Type': 'application/octet-stream' },
    body: rgba,
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || `HTTP ${res.status}`);
  }
  if (!(res.headers.get('content-type') || '').includes('image/png')) throw new Error('Unexpected server response');
  const blob = await res.blob();
  cutoutBlob = blob;
  return blob;
}

// --- Compose ID photo ---
function composeIdPhoto(cutoutBlob, idType, bgColor) {
  return new Promise((resolve) => {
    const size = ID_SIZES[idType] || ID_SIZES['passport-us'];
    const cv = document.createElement('canvas');
    cv.width = size.w; cv.height = size.h;
    const ctx = cv.getContext('2d');

    // Fill background
    ctx.fillStyle = BG_COLORS[bgColor] || '#ffffff';
    ctx.fillRect(0, 0, size.w, size.h);

    // Draw cutout centered, covering the frame with slight padding
    const img = new Image();
    const objectUrl = URL.createObjectURL(cutoutBlob);
    img.onerror = () => { URL.revokeObjectURL(objectUrl); resolve(null); };
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      const pad = 0.08; // 8% padding on each side
      const drawW = size.w * (1 - 2 * pad);
      const drawH = size.h * (1 - 2 * pad);
      const scale = Math.min(drawW / img.width, drawH / img.height);
      const dw = img.width * scale;
      const dh = img.height * scale;
      const dx = (size.w - dw) / 2;
      const dy = (size.h - dh) / 2;
      ctx.drawImage(img, dx, dy, dw, dh);
      resolve(cv);
    };
    img.src = objectUrl;
  });
}

// --- Print sheet (A4 at 300 DPI = 2480×3508 px) ---
function composePrintSheet(photoCanvas, idType) {
  const sheetW = 2480, sheetH = 3508;
  const cv = document.createElement('canvas');
  cv.width = sheetW; cv.height = sheetH;
  const ctx = cv.getContext('2d');
  ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, sheetW, sheetH);
  const size = ID_SIZES[idType] || ID_SIZES['passport-us'];
  const margin = 60, gap = 40;
  const cols = Math.floor((sheetW - margin * 2 + gap) / (size.w + gap));
  const rows = Math.floor((sheetH - margin * 2 + gap) / (size.h + gap));
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    ctx.drawImage(photoCanvas, margin + c * (size.w + gap), margin + r * (size.h + gap), size.w, size.h);
  }
  return { canvas: cv, count: cols * rows, w: sheetW, h: sheetH };
}
function encodeCanvas(canvas, settings) {
  const mime = settings.format === 'jpeg' ? 'image/jpeg' : 'image/png';
  return new Promise((resolve, reject) => canvas.toBlob(
    blob => blob ? resolve(blob) : reject(new Error('Unable to encode photo')),
    mime, Number(settings.quality) / 100,
  ));
}

async function runIdPhoto() {
  if (!originalBlob) { toast(t('ai.loadFirst'), 'err'); return; }
  if (runBtn.disabled) return;
  if (!ensureServerConsent()) { statusLine.textContent = t('privacy.cancelled'); return; }
  ++uploadId; // invalidate image decoding started before this run
  const s = getSettings();
  runBtn.disabled = true;
  document.querySelectorAll('#sideControls input, #sideControls select, #resetBtn').forEach(el => { el.disabled = true; });
  downloadBtn.classList.add('hidden');
  statusLine.textContent = t('ai.removing');
  progressBar.style.width = '20%';
  progressBar.parentElement.setAttribute('aria-valuenow', '20');
  progressBar.parentElement.setAttribute('aria-label', t('a11y.progress', { pct: 20 }));
  const t0 = Date.now();

  try {
    // Step 1: background removal
    const bitmap = await decodeImage(originalBlob);
    let cutout;
    try { cutout = await removeBackground(bitmap); } finally { bitmap.close?.(); }
    progressBar.style.width = '60%';
    progressBar.parentElement.setAttribute('aria-valuenow', '60');
    progressBar.parentElement.setAttribute('aria-label', t('a11y.progress', { pct: 60 }));
    statusLine.textContent = t('ai.composing');

    clearPreviews();
    showPreview('cutoutPreview', cutout, 'idp.alt.cutout');
    document.getElementById('cutoutDims').textContent = t('ai.cutoutReady');

    const resultCanvas = await composeIdPhoto(cutout, s.idType, s.bgColor);
    if (!resultCanvas) throw new Error('Unable to decode cutout image');
    resultBlob = await encodeCanvas(resultCanvas, s);
    showPreview('resultPreview', resultBlob, 'idp.alt.result');
    const resultSize = ID_SIZES[s.idType] || ID_SIZES['passport-us'];
    document.getElementById('resultDims').textContent = `${resultSize.w}×${resultSize.h} px`;

    sheetBlob = null;
    if (s.printSheet) {
      const sheet = composePrintSheet(resultCanvas, s.idType);
      sheetBlob = await encodeCanvas(sheet.canvas, s);
      showPreview('sheetPreview', sheetBlob, 'idp.alt.sheet');
      document.getElementById('sheetDims').textContent = t('ai.sheetDims', { count: sheet.count, w: sheet.w, h: sheet.h });
    }
    document.querySelector('#viewTabs [data-view="sheet"]').disabled = !s.printSheet;

    document.getElementById('viewTabs').classList.remove('hidden');
    setView('result');
    downloadBtn.classList.remove('hidden');
    downloadBtn.onclick = () => {
      const sheetSelected = currentView === 'sheet' && !!sheetBlob;
      const blob = sheetSelected ? sheetBlob : resultBlob;
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `id-photo-${s.idType}${sheetSelected ? '-sheet' : ''}.${s.format === 'jpeg' ? 'jpg' : 'png'}`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    };
    statusLine.textContent = t('ai.idReady');
    progressBar.style.width = '100%';
    progressBar.parentElement.setAttribute('aria-valuenow', '100');
    progressBar.parentElement.setAttribute('aria-label', t('a11y.progress', { pct: 100 }));
    if (getTelemetryEnabled()) {
      const ms = Date.now() - t0;
      recordTelemetry('mattingRequests');
      recordTelemetry('decontaminateRequests');
      recordInferMs(ms, 'id-photo');
    }
  } catch (e) {
    statusLine.textContent = t('ai.error', { msg: e.message });
    console.error(e);
    toast(t('ai.error', { msg: e.message }), 'err');
  } finally {
    runBtn.disabled = false;
    document.querySelectorAll('#sideControls input, #sideControls select, #resetBtn').forEach(el => { el.disabled = false; });
  }
}

runBtn.onclick = runIdPhoto;
document.getElementById('resetBtn').onclick = () => {
  store.resetTool(TOOL_ID);
  for (const [key, value] of Object.entries(defaults)) {
    const el = document.getElementById('setting-' + key);
    if (!el) continue;
    if (el.type === 'checkbox') el.checked = value; else el.value = value;
  }
  if (resultBlob) { downloadBtn.classList.add('hidden'); statusLine.textContent = t('ai.settingsChanged'); }
};
document.querySelectorAll('#viewTabs button').forEach(button => button.addEventListener('click', () => {
  if (!button.disabled) setView(button.dataset.view);
}));

// Keyboard shortcuts
document.addEventListener('keydown', (e) => {
  if (e.ctrlKey && e.key === 'Enter') { e.preventDefault(); runIdPhoto(); }
  else if (e.ctrlKey && e.key === 's') {
    e.preventDefault();
    if (!downloadBtn.classList.contains('hidden')) downloadBtn.click();
  }
});

// --- Boot ---
store.loadAll();
await loadI18n();
setTheme(store.getGlobal('theme'));
document.getElementById('langBtn').textContent = document.documentElement.lang === 'bn' ? 'EN' : 'বাং';
document.getElementById('langBtn').onclick = async () => {
  const next = document.documentElement.lang === 'bn' ? 'en' : 'bn';
  store.setGlobal('lang', next);
  setLang(next);
  location.reload();
};
document.getElementById('themeBtn').onclick = async () => {
  const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
  setTheme(next);
  store.setGlobal('theme', next);
};

await loadRegistry();
registerSW();
