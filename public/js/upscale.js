/* Tools AI — upscale tool page. Extracted from the page's inline <script type="module">
   so it stops being blocked by the site CSP (script-src 'self'). */
import { ensureServerConsent } from './server-consent.js';
import { loadI18n, t, setLang, setTheme, pick } from './i18n.js';
import * as store from './store.js';
import { decodeImage, imageToPng } from './image-input.js';
import { batch, renderBatchGrid, runBatch, downloadBatchZip, loadBatchFiles } from './batch.js';
import { installErrorBoundary, showPageError } from './ui.js';
import { getTelemetryEnabled, recordTelemetry, recordInferMs, registerSW } from './store.js';
const TOOL_ID = 'upscale';

// i18n + theme
store.loadAll();
await loadI18n();
setLang(store.getGlobal('lang') || 'en');
installErrorBoundary();
for (const el of document.querySelectorAll('[data-i18n]')) el.textContent = t(el.dataset.i18n);
setTheme(store.getGlobal('theme') || 'light');
document.getElementById('langBtn').textContent = store.getGlobal('lang') === 'bn' ? 'EN' : 'বাং';
document.getElementById('langBtn').onclick = async () => {
  const next = store.getGlobal('lang') === 'bn' ? 'en' : 'bn';
  store.setGlobal('lang', next);
  location.reload();
};
document.getElementById('themeBtn').onclick = async () => {
  const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
  setTheme(next);
  store.setGlobal('theme', next);
};

// Fetch tool registry for settings
let toolDef;
try {
  const registry = await store.getRegistry();
  toolDef = registry.tools.find(t => t.id === TOOL_ID);
} catch (e) {
  console.error('tool registry load failed', e);
  showPageError('err.registry', { msg: e.message });
}

// Settings UI
const side = document.getElementById('sideControls');
side.innerHTML = '';
document.getElementById('toolName').textContent = toolDef ? pick(toolDef, 'name') : 'Image Upscaler';
document.getElementById('toolDesc').textContent = toolDef ? pick(toolDef, 'description') : 'Upscale an image 4× with ESPCN super-resolution.';
if (toolDef) {
  const saved = store.effectiveSettings(toolDef);
  for (const s of toolDef.settings || []) {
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
        oe.textContent = store.getGlobal('lang') === 'bn' ? (o.labelBn || o.label) : o.label;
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
    }
    input.id = 'setting-' + s.key;
    lbl.htmlFor = input.id;
    input.addEventListener(input.type === 'range' ? 'input' : 'change', () => {
      store.setToolSetting(TOOL_ID, s.key, input.type === 'range' ? Number(input.value) : input.value);
      if (resultUrl) { downloadBtn.classList.add('hidden'); statusLine.textContent = t('ai.settingsChanged'); }
    });
    wrap.appendChild(input);
    side.appendChild(wrap);
  }
}

// Default settings
const defaults = toolDef ? Object.fromEntries(toolDef.settings.map(s => [s.key, s.default])) : { maxIn: '512' };

function getSettings() {
  const s = {};
  for (const k of Object.keys(defaults)) {
    const el = document.getElementById('setting-' + k);
    s[k] = el ? el.value : defaults[k];
  }
  return s;
}

document.getElementById('resetBtn').onclick = () => {
  store.resetTool(TOOL_ID);
  for (const k of Object.keys(defaults)) {
    const el = document.getElementById('setting-' + k);
    if (el) el.value = defaults[k];
  }
  if (resultUrl) { downloadBtn.classList.add('hidden'); statusLine.textContent = t('ai.settingsChanged'); }
};

function setView(view) {
  for (const name of ['original', 'result', 'compare']) {
    document.getElementById('view' + name[0].toUpperCase() + name.slice(1)).classList.toggle('hidden', name !== view);
  }
  document.querySelectorAll('#viewTabs button').forEach(button => {
    const active = button.dataset.view === view; button.classList.toggle('active', active); button.setAttribute('aria-pressed', String(active));
  });
}
document.querySelectorAll('#viewTabs button').forEach(button => {
  button.addEventListener('click', () => {
    if (button.dataset.view !== 'original' && downloadBtn.classList.contains('hidden')) return;
    if (!button.disabled) setView(button.dataset.view);
  });
});

// File handling
const dropzone = document.getElementById('dropzone');
const fileInput = document.getElementById('fileInput');
const workspace = document.getElementById('workspace');
const originalImg = document.getElementById('originalImg');
const resultImg = document.getElementById('resultImg');
const runBtn = document.getElementById('runBtn');
const downloadBtn = document.getElementById('downloadBtn');
const statusLine = document.getElementById('statusLine');
const progress = document.getElementById('progress');
const progressBar = progress.querySelector('div');

let originalBlob = null;
let originalUrl = null;
let resultUrl = null;
let uploadId = 0;
function toast(message) {
  const box = document.getElementById('toasts');
  const el = document.createElement('div'); el.className = 'toast err';
  el.setAttribute('role', 'alert'); el.textContent = message; box.appendChild(el);
  setTimeout(() => el.remove(), 3600);
}
function clearUrls() {
  if (originalUrl) URL.revokeObjectURL(originalUrl);
  if (resultUrl) URL.revokeObjectURL(resultUrl);
  originalUrl = resultUrl = null;
}
window.addEventListener('pagehide', clearUrls);

dropzone.onclick = () => fileInput.click();
dropzone.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fileInput.click(); } };
fileInput.onchange = (e) => { const files = Array.from(e.target.files || []); e.target.value = ''; if (files.length > 1) void loadBatchQueue(files); else if (files[0]) void loadFile(files[0]); };
dropzone.ondragover = (e) => { e.preventDefault(); dropzone.style.borderColor = 'var(--accent)'; };
dropzone.ondragleave = () => { dropzone.style.borderColor = ''; };
dropzone.ondrop = (e) => {
  e.preventDefault(); dropzone.style.borderColor = '';
  const files = Array.from(e.dataTransfer.files || []);
  if (files.length > 1) void loadBatchQueue(files); else if (files[0]) void loadFile(files[0]);
};
window.addEventListener('paste', e => {
  if (e.target?.closest?.('input, textarea, [contenteditable="true"]')) return;
  const item = Array.from(e.clipboardData?.items || []).find(i => /^image\/(png|jpeg|webp)$/.test(i.type));
  const file = item?.getAsFile();
  if (file) void loadFile(file);
});

async function loadFile(file) {
  if (runBtn.disabled) { toast(t('ai.wait')); return; }
  const id = ++uploadId;
  if (!/^image\/(png|jpeg|webp)$/.test(file.type)) { toast(t('batch.readError')); return; }
  try {
    const bitmap = await decodeImage(file);
    const tooBig = bitmap.width * bitmap.height > 40_000_000;
    bitmap.close?.();
    if (id !== uploadId) return;
    if (tooBig) { toast(t('rb.fileTooBig')); return; }
  } catch { if (id === uploadId) toast(t('batch.readError')); return; }
  clearUrls();
  originalBlob = file;
  originalUrl = URL.createObjectURL(file);
  originalImg.src = originalUrl; originalImg.classList.remove('hidden');
  document.getElementById('compareOrig').src = originalUrl;
  setView('original');
  workspace.classList.remove('hidden');
  document.getElementById('viewTabs').classList.remove('hidden');
  downloadBtn.classList.add('hidden');
  resultImg.classList.add('hidden');
  document.getElementById('viewResult').classList.add('hidden');
  document.getElementById('viewCompare').classList.add('hidden');
  document.getElementById('viewOriginal').classList.remove('hidden');
  progressBar.style.width = '0%';
  progressBar.parentElement.setAttribute('aria-valuenow', '0');
  document.querySelectorAll('#viewTabs button').forEach(button => { button.disabled = button.dataset.view !== 'original'; });
  statusLine.textContent = t('ai.ready');
}

async function loadBatchQueue(files) {
  const items = await loadBatchFiles(files);
  if (!items.length) return;
  batch.mode = 'upscale';
  document.getElementById('batchPanel').classList.remove('hidden');
  document.getElementById('batchProgress').textContent = '';
  document.getElementById('batchZipBtn').classList.add('hidden');
  renderBatchGrid(document.getElementById('batchGrid'), { ext: 'png' });
}

async function processUpscaleBatchItem(item) {
  const settings = getSettings();
  const png = await imageToPng(item.file, Number(settings.maxIn) || 512);
  const response = await fetch('/api/infer/upscale', {
    method: 'POST', headers: { 'Content-Type': 'image/png' }, body: png,
  });
  if (!response.ok) {
    const err = await response.json().catch(() => ({}));
    throw new Error(err.error || `HTTP ${response.status}`);
  }
  if (!(response.headers.get('content-type') || '').includes('image/png')) throw new Error('Unexpected server response');
  const blob = await response.blob();
  const stem = item.name.replace(/\.[a-z0-9]+$/i, '') || 'image';
  return { blobUrl: URL.createObjectURL(blob), downloadName: `${stem}-upscaled-4x.png` };
}

function setupBatchControls() {
  const run = document.getElementById('batchRunBtn');
  const zip = document.getElementById('batchZipBtn');
  run.addEventListener('click', async () => {
    if (!batch.items.length || !ensureServerConsent()) { if (batch.items.length) statusLine.textContent = t('privacy.cancelled'); return; }
    batch.processFn = processUpscaleBatchItem;
    batch.onProgress = (item, pct) => {
      document.getElementById('batchProgress').textContent = `${item.name}: ${t('batch.status.processing')} ${pct}%`;
      renderBatchGrid(document.getElementById('batchGrid'), { ext: 'png' });
    };
    batch.onComplete = (done, total) => {
      document.getElementById('batchProgress').textContent = t('batch.complete', { done, total });
      zip.classList.toggle('hidden', done === 0);
      renderBatchGrid(document.getElementById('batchGrid'), { ext: 'png' });
    };
    await runBatch();
  });
  zip.addEventListener('click', () => void downloadBatchZip('upscaled-images.zip').catch((e) => toast(t('ai.error', { msg: e.message }))));
}
setupBatchControls();

async function runUpscale() {
  if (!originalBlob || runBtn.disabled) return;
  if (!ensureServerConsent()) { statusLine.textContent = t('privacy.cancelled'); return; }
  ++uploadId; // invalidate image decoding started before this run
  const settings = getSettings();
  runBtn.disabled = true;
  document.querySelectorAll('#sideControls input, #sideControls select, #resetBtn').forEach(el => { el.disabled = true; });
  downloadBtn.classList.add('hidden');
  statusLine.textContent = t('ai.upscaling');
  progressBar.style.width = '0%';
  progressBar.parentElement.setAttribute('aria-valuenow', '0');
  progressBar.parentElement.setAttribute('aria-label', t('a11y.progress', { pct: 0 }));
  const t0 = Date.now();

  try {
    const png = await imageToPng(originalBlob, Number(settings.maxIn) || 512);
    const r = await fetch('/api/infer/upscale', {
      method: 'POST',
      headers: { 'Content-Type': 'image/png' },
      body: png,
    });
    if (!r.ok) {
      const err = await r.json().catch(() => ({}));
      throw new Error(err.error || `HTTP ${r.status}`);
    }
    if (!(r.headers.get('content-type') || '').includes('image/png')) throw new Error('Unexpected server response');
    const blob = await r.blob();
    if (resultUrl) URL.revokeObjectURL(resultUrl);
    resultUrl = URL.createObjectURL(blob);
    resultImg.src = resultUrl;
    document.getElementById('compareUp').src = resultUrl;
    setView('result');
    document.querySelectorAll('#viewTabs button').forEach(button => { button.disabled = false; });
    resultImg.classList.remove('hidden');
    document.getElementById('viewResult').classList.remove('hidden');
    downloadBtn.classList.remove('hidden');
    downloadBtn.onclick = () => {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'upscaled-4x.png';
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    };
    statusLine.textContent = t('ai.upscaled');
    progressBar.style.width = '100%';
    progressBar.parentElement.setAttribute('aria-valuenow', '100');
    progressBar.parentElement.setAttribute('aria-label', t('a11y.progress', { pct: 100 }));
    if (getTelemetryEnabled()) {
      const ms = Date.now() - t0;
      recordTelemetry('upscaleRequests');
      recordInferMs(ms, 'upscale');
    }
  } catch (e) {
    statusLine.textContent = t('ai.error', { msg: e.message });
    console.error(e);
  } finally {
    runBtn.disabled = false;
    document.querySelectorAll('#sideControls input, #sideControls select, #resetBtn').forEach(el => { el.disabled = false; });
  }
}

runBtn.onclick = runUpscale;
registerSW();
document.addEventListener('keydown', (e) => {
  if ((e.ctrlKey && e.key === 'Enter') || (e.ctrlKey && e.key === 's')) {
    e.preventDefault();
    if (e.key === 'Enter') runUpscale();
    else if (downloadBtn.classList.contains('hidden') === false) downloadBtn.click();
  }
});

// Compare supports mouse, touch/pointer and keyboard.
const compareHandle = document.getElementById('compareHandle');
const compareTop = document.getElementById('compareTop');
function compareAt(pct) {
  pct = Math.max(0, Math.min(100, pct));
  compareHandle.style.left = pct + '%';
  compareTop.style.width = pct + '%';
  compareHandle.setAttribute('aria-valuenow', String(Math.round(pct)));
}
let dragging = false;
compareHandle.addEventListener('pointerdown', (event) => {
  dragging = true;
  compareHandle.setPointerCapture?.(event.pointerId);
});
compareHandle.addEventListener('pointerup', () => { dragging = false; });
compareHandle.addEventListener('pointercancel', () => { dragging = false; });
compareHandle.addEventListener('pointermove', (event) => {
  if (!dragging) return;
  const rect = document.getElementById('viewCompare').getBoundingClientRect();
  if (rect.width) compareAt((event.clientX - rect.left) / rect.width * 100);
});
compareHandle.addEventListener('keydown', (event) => {
  const current = Number(compareHandle.getAttribute('aria-valuenow')) || 0;
  const next = event.key === 'ArrowLeft' ? current - 1 : event.key === 'ArrowRight' ? current + 1 : event.key === 'Home' ? 0 : event.key === 'End' ? 100 : null;
  if (next !== null) { event.preventDefault(); compareAt(next); }
});
compareAt(50);
