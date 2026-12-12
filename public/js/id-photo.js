/* Tools AI — id-photo tool page. Extracted from the page's inline <script type="module">
   so it stops being blocked by the site CSP (script-src 'self'). */
import { loadI18n, t, setLang, setTheme } from './i18n.js';
import * as store from './store.js';
import { getTelemetryEnabled, recordTelemetry, recordInferMs, registerSW } from './store.js';

const TOOL_ID = 'id-photo';
let toolDef = null;

async function loadRegistry() {
  try {
    const r = await fetch('/api/tools');
    const registry = await r.json();
    toolDef = registry.tools.find(t => t.id === TOOL_ID);
    if (toolDef) {
      document.getElementById('toolName').textContent = toolDef.name;
      document.getElementById('toolDesc').textContent = toolDef.description;
      renderSettings(toolDef.settings || []);
      hydrateDefaults(toolDef.settings || []);
    }
  } catch (e) {
    console.error('registry load failed', e);
  }
}

function renderSettings(settings) {
  const side = document.getElementById('sideControls');
  side.innerHTML = '';
  for (const s of settings) {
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
    } else if (s.type === 'toggle') {
      input = document.createElement('input');
      input.type = 'checkbox';
      input.checked = s.default;
      input.style.width = 'unset';
      input.style.marginLeft = '0';
    }
    input.id = 'setting-' + s.key;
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
fileInput.onchange = (e) => { if (e.target.files[0]) loadFile(e.target.files[0]); };
dropzone.ondragover = (e) => { e.preventDefault(); dropzone.style.borderColor = 'var(--accent)'; };
dropzone.ondragleave = () => { dropzone.style.borderColor = ''; };
dropzone.ondrop = (e) => {
  e.preventDefault();
  dropzone.style.borderColor = '';
  if (e.dataTransfer.files[0]) loadFile(e.dataTransfer.files[0]);
};

async function loadFile(file) {
  if (!file.type.startsWith('image/')) {
    toast('That file is not a supported image.', 'err');
    return;
  }
  originalBlob = file;
  workspace.classList.remove('hidden');
  document.getElementById('viewTabs').classList.remove('hidden');
  downloadBtn.classList.add('hidden');
  cutoutBlob = null;
  resultBlob = null;
  sheetBlob = null;
  document.getElementById('cutoutPreview').innerHTML = '';
  document.getElementById('resultPreview').innerHTML = '';
  document.getElementById('sheetPreview').innerHTML = '';
  statusLine.textContent = 'Ready — click "Make ID photo" to remove background';
}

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

function setView(v) {
  document.getElementById('viewCutout').classList.add('hidden');
  document.getElementById('viewResult').classList.add('hidden');
  document.getElementById('viewSheet').classList.add('hidden');
  for (const b of document.querySelectorAll('#viewTabs button')) b.classList.toggle('active', b.dataset.view === v);
  document.getElementById('view' + v.charAt(0).toUpperCase() + v.slice(1)).classList.remove('hidden');
}

// --- Background removal via server ---
async function removeBackground(bitmap) {
  // Resize to max 1024px for inference
  const maxDim = 1024;
  let { width: w, height: h } = bitmap;
  const scale = Math.min(1, maxDim / Math.max(w, h));
  if (scale < 1) { w = Math.round(w * scale); h = Math.round(h * scale); }
  const cv = document.createElement('canvas');
  cv.width = w; cv.height = h;
  const ctx = cv.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(bitmap, 0, 0, w, h);
  const rgba = ctx.getImageData(0, 0, w, h).data;

  const s = getSettings();
  const qs = new URLSearchParams({
    w: '1024', h: '1024',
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
    img.onload = () => {
      const pad = 0.08; // 8% padding on each side
      const drawW = size.w * (1 - 2 * pad);
      const drawH = size.h * (1 - 2 * pad);
      const scale = Math.min(drawW / img.width, drawH / img.height);
      const dw = img.width * scale;
      const dh = img.height * scale;
      const dx = (size.w - dw) / 2;
      const dy = (size.h - dh) / 2;
      ctx.drawImage(img, dx, dy, dw, dh);
      resolve(cv.toDataURL('image/png'));
    };
    img.src = URL.createObjectURL(cutoutBlob);
  });
}

// --- Print sheet (A4 at 300 DPI = 2480×3508 px) ---
function composePrintSheet(resultDataUrl, idType, printSheet) {
  return new Promise((resolve) => {
    const sheetW = 2480; // A4 at 300 DPI
    const sheetH = 3508;
    const cv = document.createElement('canvas');
    cv.width = sheetW; cv.height = sheetH;
    const ctx = cv.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, sheetW, sheetH);

    const img = new Image();
    img.onload = () => {
      const size = ID_SIZES[idType] || ID_SIZES['passport-us'];
      const margin = 60;
      const gap = 40;
      const cols = Math.floor((sheetW - margin * 2 + gap) / (size.w + gap));
      const rows = Math.floor((sheetH - margin * 2 + gap) / (size.h + gap));
      const count = cols * rows;
      let placed = 0;
      for (let r = 0; r < rows && placed < count; r++) {
        for (let c = 0; c < cols && placed < count; c++) {
          const x = margin + c * (size.w + gap);
          const y = margin + r * (size.h + gap);
          ctx.drawImage(img, x, y, size.w, size.h);
          placed++;
        }
      }
      resolve({ blob: null, count, dataUrl: cv.toDataURL('image/png'), w: sheetW, h: sheetH });
    };
    img.src = resultDataUrl;
  });
}

async function runIdPhoto() {
  if (!originalBlob) { toast('Load an image first.', 'err'); return; }
  if (runBtn.disabled) return;
  const s = getSettings();
  runBtn.disabled = true;
  downloadBtn.classList.add('hidden');
  statusLine.textContent = 'Removing background…';
  progressBar.style.width = '20%';
  progressBar.parentElement.setAttribute('aria-valuenow', '20');
  progressBar.parentElement.setAttribute('aria-label', t('a11y.progress', { pct: 20 }));
  const t0 = Date.now();

  try {
    // Step 1: background removal
    const bitmap = await createImageBitmap(originalBlob);
    const cutout = await removeBackground(bitmap);
    progressBar.style.width = '60%';
    progressBar.parentElement.setAttribute('aria-valuenow', '60');
    progressBar.parentElement.setAttribute('aria-label', t('a11y.progress', { pct: 60 }));
    statusLine.textContent = 'Compositing ID photo…';

    // Show cutout
    const cutoutPrev = document.getElementById('cutoutPreview');
    cutoutPrev.innerHTML = '';
    const ci = document.createElement('img');
    ci.src = URL.createObjectURL(cutout);
    ci.style.maxWidth = '100%';
    cutoutPrev.appendChild(ci);
    document.getElementById('cutoutDims').textContent = 'Cutout ready';
    setView('cutout');

    // Step 2: compose onto background
    const resultDataUrl = await composeIdPhoto(cutout, s.idType, s.bgColor);
    const resultImg = new Image();
    resultImg.onload = () => {
      const cv = document.createElement('canvas');
      cv.width = resultImg.width; cv.height = resultImg.height;
      const ctx = cv.getContext('2d');
      ctx.drawImage(resultImg, 0, 0);
      resultBlob = null;
      cv.toBlob((b) => {
        resultBlob = b;
        const rPrev = document.getElementById('resultPreview');
        rPrev.innerHTML = '';
        const ri = document.createElement('img');
        ri.src = URL.createObjectURL(b);
        ri.style.maxWidth = '100%';
        rPrev.appendChild(ri);
        document.getElementById('resultDims').textContent = `${resultImg.width}×${resultImg.height} px`;
        progressBar.style.width = '85%';
        progressBar.parentElement.setAttribute('aria-valuenow', '85');
        progressBar.parentElement.setAttribute('aria-label', t('a11y.progress', { pct: 85 }));
      }, 'image/png', ((Number(s.quality) || 92) / 100));
    };
    resultImg.src = resultDataUrl;

    // Step 3: print sheet if requested
    if (s.printSheet) {
      const sheet = await composePrintSheet(resultDataUrl, s.idType, true);
      const sPrev = document.getElementById('sheetPreview');
      sPrev.innerHTML = '';
      const si = document.createElement('img');
      si.src = sheet.dataUrl;
      si.style.maxWidth = '100%';
      sPrev.appendChild(si);
      document.getElementById('sheetDims').textContent = `${sheet.count} photos per sheet (${sheet.w}×${sheet.h} px)`;
      sheetBlob = null;
      fetch(sheet.dataUrl).then(r => r.blob()).then(b => { sheetBlob = b; });
    }

    setView('result');
    downloadBtn.classList.remove('hidden');
    downloadBtn.onclick = () => {
      const blob = s.printSheet && sheetBlob ? sheetBlob : resultBlob;
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `id-photo-${s.idType}.${s.format === 'jpeg' ? 'jpg' : 'png'}`;
      a.click();
    };
    statusLine.textContent = 'ID photo ready';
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
    statusLine.textContent = 'Error: ' + e.message;
    console.error(e);
    toast('ID photo failed: ' + e.message, 'err');
  } finally {
    runBtn.disabled = false;
  }
}

runBtn.onclick = runIdPhoto;
document.getElementById('resetBtn').onclick = () => {
  // reset handled by reloading defaults on next open
};

// Keyboard shortcuts
document.addEventListener('keydown', (e) => {
  if (e.ctrlKey && e.key === 'Enter') { e.preventDefault(); runIdPhoto(); }
  else if (e.ctrlKey && e.key === 's') {
    e.preventDefault();
    if (!downloadBtn.classList.contains('hidden')) downloadBtn.click();
  }
});

// --- Boot ---
await loadI18n();
document.getElementById('langBtn').textContent = document.documentElement.lang === 'bn' ? 'EN' : 'বাং';
document.getElementById('langBtn').onclick = async () => {
  const next = document.documentElement.lang === 'bn' ? 'en' : 'bn';
  await setLang(next);
  location.reload();
};
document.getElementById('themeBtn').onclick = async () => {
  const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
  document.documentElement.dataset.theme = next;
};

await loadRegistry();
registerSW();
