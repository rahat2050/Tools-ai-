/* Tools AI — ID Photo Maker tool page */
import { t, pick, setLang, getLang, applyI18n } from './i18n.js';
import * as store from './store.js';
import { $, toast, downloadBlob, copyBlobToClipboard } from './tool-common.js';

const TOOL_ID = 'id-photo';
let toolDef = null;

const ID_SIZES = {
  'passport-us':    { w: 600, h: 600, label: '2×2 in (51×51 mm)' },
  'passport-intl':  { w: 413, h: 531, label: '35×45 mm' },
  'india-passport': { w: 413, h: 413, label: '35×35 mm' },
  'visa':           { w: 591, h: 591, label: '50×50 mm' },
};

const BG_COLORS = {
  white: '#ffffff',
  lightblue: '#e6f3ff',
  gray: '#e0e0e0',
};

let defaults = {};
let originalBlob = null;
let cutoutBlob = null;
let resultBlob = null;
let sheetBlob = null;



function setView(v) {
  document.getElementById('viewCutout').classList.add('hidden');
  document.getElementById('viewResult').classList.add('hidden');
  document.getElementById('viewSheet').classList.add('hidden');
  for (const b of document.querySelectorAll('#viewTabs button')) b.classList.toggle('active', b.dataset.view === v);
  const el = document.getElementById('view' + v.charAt(0).toUpperCase() + v.slice(1));
  if (el) el.classList.remove('hidden');
}

function renderSettings(settings) {
  const side = document.getElementById('sideControls');
  side.innerHTML = '';
  defaults = {};
  for (const s of settings) {
    defaults[s.key] = s.default;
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
      for (const o of s.options || []) {
        const oe = document.createElement('option');
        oe.value = o.value;
        oe.textContent = pick(o, 'label');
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
      input.className = 'sel';
    } else if (s.type === 'toggle') {
      input = document.createElement('input');
      input.type = 'checkbox';
      input.checked = !!s.default;
      input.style.width = 'unset';
      input.style.marginLeft = '0';
    } else {
      input = document.createElement('input');
      input.type = 'text';
      input.className = 'sel';
      input.value = s.default ?? '';
    }
    input.id = 'setting-' + s.key;
    wrap.appendChild(input);
    side.appendChild(wrap);
  }
}

function getSettings() {
  const s = { ...defaults };
  for (const k of Object.keys(defaults)) {
    const el = document.getElementById('setting-' + k);
    if (!el) continue;
    if (el.type === 'checkbox') s[k] = el.checked;
    else s[k] = el.value;
  }
  return s;
}

async function loadFile(file) {
  if (!file || !file.type.startsWith('image/')) {
    toast(t('rb.notImage'), 'err');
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
  statusLine.textContent = t('rb.status.idle');
}

async function removeBackground(bitmap) {
  const maxDim = 1024;
  let { width: w, height: h } = bitmap;
  const scale = Math.min(1, maxDim / Math.max(w, h));
  if (scale < 1) { w = Math.round(w * scale); h = Math.round(h * scale); }
  const cv = document.createElement('canvas');
  cv.width = w; cv.height = h;
  const ctx = cv.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(bitmap, 0, 0, w, h);
  const rgba = ctx.getImageData(0, 0, w, h).data;

  const qs = new URLSearchParams({
    w: String(w),
    h: String(h),
    threshold: '0.5',
    feather: '0.08',
    gamma: '1',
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

function composeIdPhoto(cutout, idType, bgColor) {
  return new Promise((resolve, reject) => {
    const size = ID_SIZES[idType] || ID_SIZES['passport-us'];
    const cv = document.createElement('canvas');
    cv.width = size.w; cv.height = size.h;
    const ctx = cv.getContext('2d');
    ctx.fillStyle = BG_COLORS[bgColor] || '#ffffff';
    ctx.fillRect(0, 0, size.w, size.h);

    const img = new Image();
    img.onload = () => {
      const pad = 0.08;
      const drawW = size.w * (1 - 2 * pad);
      const drawH = size.h * (1 - 2 * pad);
      const scale = Math.min(drawW / img.width, drawH / img.height);
      const dw = img.width * scale;
      const dh = img.height * scale;
      const dx = (size.w - dw) / 2;
      const dy = (size.h - dh) / 2;
      ctx.drawImage(img, dx, dy, dw, dh);
      resolve({ dataUrl: cv.toDataURL('image/png'), width: size.w, height: size.h });
    };
    img.onerror = () => reject(new Error('Failed to load cutout image'));
    img.src = URL.createObjectURL(cutout);
  });
}

function composePrintSheet(resultDataUrl, idType) {
  return new Promise((resolve, reject) => {
    const sheetW = 2480;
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
      resolve({ count, dataUrl: cv.toDataURL('image/png'), w: sheetW, h: sheetH });
    };
    img.onerror = () => reject(new Error('Failed to compose print sheet'));
    img.src = resultDataUrl;
  });
}

async function runIdPhoto() {
  if (!originalBlob) { toast(t('rb.err.noImage'), 'err'); return; }
  if (runBtn.disabled) return;
  const s = getSettings();
  runBtn.disabled = true;
  downloadBtn.classList.add('hidden');
  statusLine.textContent = 'Removing background…';
  progressBar.style.width = '20%';
  progressBar.parentElement.setAttribute('aria-valuenow', '20');
  progressBar.parentElement.setAttribute('aria-label', t('a11y.progress', { pct: 20 }));

  try {
    const bitmap = await createImageBitmap(originalBlob);
    const cutout = await removeBackground(bitmap);
    bitmap.close();
    progressBar.style.width = '60%';
    progressBar.parentElement.setAttribute('aria-valuenow', '60');
    progressBar.parentElement.setAttribute('aria-label', t('a11y.progress', { pct: 60 }));
    statusLine.textContent = 'Compositing ID photo…';

    const cutoutPrev = document.getElementById('cutoutPreview');
    cutoutPrev.innerHTML = '';
    const ci = document.createElement('img');
    ci.src = URL.createObjectURL(cutout);
    ci.style.maxWidth = '100%';
    cutoutPrev.appendChild(ci);
    document.getElementById('cutoutDims').textContent = 'Cutout ready';
    setView('cutout');

    const composed = await composeIdPhoto(cutout, s.idType || 'passport-us', s.bgColor || 'white');
    const resultImg = new Image();
    await new Promise((resolve, reject) => {
      resultImg.onload = resolve;
      resultImg.onerror = () => reject(new Error('Failed to load composed photo'));
      resultImg.src = composed.dataUrl;
    });

    const cv = document.createElement('canvas');
    cv.width = resultImg.width; cv.height = resultImg.height;
    const ctx = cv.getContext('2d');
    ctx.drawImage(resultImg, 0, 0);
    const fmt = s.format === 'jpeg' ? 'image/jpeg' : 'image/png';
    resultBlob = await new Promise((resolve) => cv.toBlob(resolve, fmt, Number(s.quality) || 0.92));

    const rPrev = document.getElementById('resultPreview');
    rPrev.innerHTML = '';
    const ri = document.createElement('img');
    ri.src = URL.createObjectURL(resultBlob);
    ri.style.maxWidth = '100%';
    rPrev.appendChild(ri);
    document.getElementById('resultDims').textContent = `${resultImg.width}×${resultImg.height} px`;
    progressBar.style.width = '85%';
    progressBar.parentElement.setAttribute('aria-valuenow', '85');
    progressBar.parentElement.setAttribute('aria-label', t('a11y.progress', { pct: 85 }));

    sheetBlob = null;
    if (String(s.printSheet) === 'true' || s.printSheet === true) {
      const sheet = await composePrintSheet(composed.dataUrl, s.idType || 'passport-us');
      const sPrev = document.getElementById('sheetPreview');
      sPrev.innerHTML = '';
      const si = document.createElement('img');
      si.src = sheet.dataUrl;
      si.style.maxWidth = '100%';
      sPrev.appendChild(si);
      document.getElementById('sheetDims').textContent = `${sheet.count} photos per sheet (${sheet.w}×${sheet.h} px)`;
      sheetBlob = await (await fetch(sheet.dataUrl)).blob();
    }

    setView('result');
    downloadBtn.classList.remove('hidden');
    const cb=document.getElementById('copyBtn'); if(cb) cb.classList.remove('hidden');
    statusLine.textContent = 'ID photo ready';
    progressBar.style.width = '100%';
    progressBar.parentElement.setAttribute('aria-valuenow', '100');
    progressBar.parentElement.setAttribute('aria-label', t('a11y.progress', { pct: 100 }));
  } catch (e) {
    console.error(e);
    statusLine.textContent = 'Error: ' + e.message;
    toast('ID photo failed: ' + e.message, 'err');
  } finally {
    runBtn.disabled = false;
  }
}

function downloadResult() {
  const s = getSettings();
  const blob = (String(s.printSheet) === 'true' || s.printSheet === true) && sheetBlob ? sheetBlob : resultBlob;
  if (!blob) return;
  downloadBlob(blob, `id-photo-${s.idType || 'passport-us'}.${s.format === 'jpeg' ? 'jpg' : 'png'}`);
}

// --- DOM refs ---
const dropzone = document.getElementById('dropzone');
const fileInput = document.getElementById('fileInput');
const workspace = document.getElementById('workspace');
const runBtn = document.getElementById('runBtn');
const downloadBtn = document.getElementById('downloadBtn');
const statusLine = document.getElementById('statusLine');
const progress = document.getElementById('progress');
const progressBar = progress.querySelector('div');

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
  store.registerSW();

  try {
    const registry = await store.getRegistry();
    toolDef = registry.tools.find(t0 => t0.id === TOOL_ID) || null;
    if (toolDef) {
      document.getElementById('toolName').textContent = pick(toolDef, 'name');
      document.getElementById('toolDesc').textContent = pick(toolDef, 'description');
      document.title = `${pick(toolDef, 'name')} — ${t('nav.tools')}`;
      renderSettings(toolDef.settings || []);
    }
  } catch (e) {
    console.error('registry load failed', e);
  }

  dropzone.onclick = () => fileInput.click();
  dropzone.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fileInput.click(); } };
  fileInput.onchange = (e) => { if (e.target.files[0]) loadFile(e.target.files[0]); };
  dropzone.ondragover = (e) => { e.preventDefault(); dropzone.style.borderColor = 'var(--accent)'; };
  dropzone.ondragleave = () => { dropzone.style.borderColor = ''; };
  dropzone.ondrop = (e) => { e.preventDefault(); dropzone.style.borderColor = ''; if (e.dataTransfer.files[0]) loadFile(e.dataTransfer.files[0]); };

  runBtn.addEventListener('click', runIdPhoto);
  downloadBtn.addEventListener('click', downloadResult);
  const copyBtn = document.getElementById('copyBtn');
  if (copyBtn) copyBtn.addEventListener('click', async () => {
    const s = getSettings();
    const blob = (String(s.printSheet) === 'true' || s.printSheet === true) && sheetBlob ? sheetBlob : resultBlob;
    if (!blob) return;
    copyBlobToClipboard(blob);
  });
  document.getElementById('resetBtn').addEventListener('click', () => {
    if (toolDef) renderSettings(toolDef.settings || []);
  });

  document.querySelectorAll('#viewTabs button').forEach((btn) => {
    btn.addEventListener('click', () => setView(btn.dataset.view));
  });

  document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); runIdPhoto(); }
    else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
      if (!downloadBtn.classList.contains('hidden')) { e.preventDefault(); downloadResult(); }
    }
  });

  setView('cutout');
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
boot().catch((e) => { console.error(e); toast('Failed to load tool: ' + e.message, 'err'); });
