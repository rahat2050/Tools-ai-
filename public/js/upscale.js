/* Tools AI — upscale tool page. Extracted from the page's inline <script type="module">
   so it stops being blocked by the site CSP (script-src 'self'). */
import { loadI18n, t, setLang, setTheme } from './i18n.js';
import * as store from './store.js';
import { getTelemetryEnabled, recordTelemetry, recordInferMs, registerSW } from './store.js';
const TOOL_ID = 'upscale';

// i18n + theme
store.loadAll();
await loadI18n();
setLang(store.getGlobal('lang') || 'en');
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
  const r = await fetch('/api/tools');
  const registry = await r.json();
  toolDef = registry.tools.find(t => t.id === TOOL_ID);
} catch (e) {
  console.error('tool registry load failed', e);
}

// Settings UI
const side = document.getElementById('sideControls');
document.getElementById('toolName').textContent = toolDef ? toolDef.name : 'Image Upscaler';
document.getElementById('toolDesc').textContent = toolDef && toolDef.description ? toolDef.description : 'Upscale an image 4× with ESPCN super-resolution.';
if (toolDef) {
  for (const s of toolDef.settings || []) {
    const wrap = document.createElement('div');
    wrap.className = 'ctl';
    const lbl = document.createElement('label');
    lbl.textContent = s.label;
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
        oe.textContent = o.label;
        input.appendChild(oe);
      }
      input.value = s.default;
    } else if (s.type === 'slider') {
      input = document.createElement('input');
      input.type = 'range';
      input.min = s.min;
      input.max = s.max;
      input.step = s.step;
      input.value = s.default;
    }
    input.id = 'setting-' + s.key;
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
  for (const k of Object.keys(defaults)) {
    const el = document.getElementById('setting-' + k);
    if (el) el.value = defaults[k];
  }
};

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

function showImage(imgEl, blob) {
  imgEl.src = URL.createObjectURL(blob);
  imgEl.classList.remove('hidden');
}

dropzone.onclick = () => fileInput.click();
dropzone.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fileInput.click(); } };
fileInput.onchange = (e) => {
  if (e.target.files[0]) loadFile(e.target.files[0]);
};
dropzone.ondragover = (e) => { e.preventDefault(); dropzone.style.borderColor = 'var(--accent)'; };
dropzone.ondragleave = () => { dropzone.style.borderColor = ''; };
dropzone.ondrop = (e) => {
  e.preventDefault();
  dropzone.style.borderColor = '';
  if (e.dataTransfer.files[0]) loadFile(e.dataTransfer.files[0]);
};

async function loadFile(file) {
  originalBlob = file;
  showImage(originalImg, file);
  workspace.classList.remove('hidden');
  document.getElementById('viewTabs').classList.remove('hidden');
  downloadBtn.classList.add('hidden');
  resultImg.classList.add('hidden');
  document.getElementById('viewResult').classList.add('hidden');
  document.getElementById('viewCompare').classList.add('hidden');
  statusLine.textContent = 'Ready';
}

async function runUpscale() {
  if (!originalBlob) return;
  const settings = getSettings();
  runBtn.disabled = true;
  downloadBtn.classList.add('hidden');
  statusLine.textContent = 'Upscaling…';
  progressBar.style.width = '0%';
  progressBar.parentElement.setAttribute('aria-valuenow', '0');
  progressBar.parentElement.setAttribute('aria-label', t('a11y.progress', { pct: 0 }));
  const t0 = Date.now();

  try {
    const form = new FormData();
    form.append('file', originalBlob);
    const r = await fetch('/api/infer/upscale', {
      method: 'POST',
      body: form,
    });
    if (!r.ok) {
      const err = await r.json().catch(() => ({}));
      throw new Error(err.error || `HTTP ${r.status}`);
    }
    const blob = await r.blob();
    showImage(resultImg, blob);
    resultImg.classList.remove('hidden');
    document.getElementById('viewResult').classList.remove('hidden');
    downloadBtn.classList.remove('hidden');
    downloadBtn.onclick = () => {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'upscaled-4x.png';
      a.click();
    };
    statusLine.textContent = 'Done — 4× upscale complete';
    progressBar.style.width = '100%';
    progressBar.parentElement.setAttribute('aria-valuenow', '100');
    progressBar.parentElement.setAttribute('aria-label', t('a11y.progress', { pct: 100 }));
    if (getTelemetryEnabled()) {
      const ms = Date.now() - t0;
      recordTelemetry('upscaleRequests');
      recordInferMs(ms, 'upscale');
    }
  } catch (e) {
    statusLine.textContent = 'Error: ' + e.message;
    console.error(e);
  } finally {
    runBtn.disabled = false;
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

// Simple compare slider
const compareHandle = document.getElementById('compareHandle');
const compareTop = document.getElementById('compareTop');
let dragging = false;
compareHandle.onmousedown = () => { dragging = true; };
window.onmouseup = () => { dragging = false; };
window.onmousemove = (e) => {
  if (!dragging) return;
  const box = document.getElementById('viewCompare');
  const rect = box.getBoundingClientRect();
  let x = e.clientX - rect.left;
  x = Math.max(0, Math.min(rect.width, x));
  compareHandle.style.left = x + 'px';
  compareTop.style.width = x + 'px';
};
