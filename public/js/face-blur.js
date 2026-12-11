/* Tools AI — Face / Plate Blur tool page */
import { t, pick, setLang, getLang, applyI18n } from './i18n.js';
import * as store from './store.js';
import { renderControls } from './controls.js';
import { $, toast, setStatus, setProgress, downloadBlob, copyBlobToClipboard } from './tool-common.js';

const MODEL_S = 1024;
const MAX_BATCH = 12;

const state = {
  registry: null,
  tool: null,
  settings: null,
  bitmap: null,
  origUrl: null,
  outBlob: null,
  outUrl: null,
  busy: false,
  view: 'result',
  cmpPct: 50,
};

/* ---------------------------------------------------------- ui helpers */

/* ---------------------------------------------------------- image helpers */
function currentRGBA(bitmap, w, h) {
  const cv = document.createElement('canvas');
  cv.width = w;
  cv.height = h;
  const ctx = cv.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(bitmap, 0, 0, w, h);
  return ctx.getImageData(0, 0, w, h).data;
}

async function loadFile(file) {
  const bitmap = await createImageBitmap(file);
  state.bitmap = bitmap;
  const w = bitmap.width;
  const h = bitmap.height;
  showImage($('#originalImg'), file);
  state.origUrl = URL.createObjectURL(file);
  $('#originalImg').src = state.origUrl;
  $('#resultImg').src = state.origUrl;
  $('#compareOrig').src = state.origUrl;
  $('#compareCut').src = state.origUrl;
  document.getElementById('viewTabs').classList.remove('hidden');
  document.getElementById('workspace').classList.remove('hidden');
  document.getElementById('downloadBtn').classList.add('hidden');
  const _cbh=document.getElementById('copyBtn'); if(_cbh) _cbh.classList.add('hidden');
  document.getElementById('modelNotice').classList.add('hidden');
  setStatus('idle');
  setProgress(0);
  checkModelAvailable();
}

function showImage(imgEl, file) {
  const url = URL.createObjectURL(file);
  imgEl.src = url;
  imgEl.onload = () => URL.revokeObjectURL(url);
}

/* ---------------------------------------------------------- model check */
function checkModelAvailable() {
  const notice = $('#modelNotice');
  // Model may not be bundled in this environment. Keep UI usable; server will return a clear error if missing.
  notice.classList.remove('hidden');
  setStatus('idle');
}

/* ---------------------------------------------------------- server inference */
async function runServer() {
  const rgba = currentRGBA(state.bitmap, state.bitmap.width, state.bitmap.height);
  const s = state.settings;
  const qs = new URLSearchParams({
    w: state.bitmap.width,
    h: state.bitmap.height,
    blur: s.blurStrength,
    faces: s.detectFaces ? '1' : '0',
    plates: s.detectPlates ? '1' : '0',
  });
  const res = await fetch('/api/infer/face-blur?' + qs.toString(), {
    method: 'POST',
    headers: { 'Content-Type': 'application/octet-stream' },
    body: rgba,
  });
  if (!res.ok) {
    let msg = 'HTTP ' + res.status;
    try { msg = (await res.json()).error || msg; } catch {}
    throw new Error(msg);
  }
  const ct = res.headers.get('content-type') || '';
  if (ct.includes('image/png')) {
    const blob = await res.blob();
    return { blob };
  }
  throw new Error('Unexpected response from server');
}

/* ---------------------------------------------------------- run */
async function runBlur() {
  if (!state.bitmap) return;
  state.busy = true;
  $('#runBtn').disabled = true;
  $('#downloadBtn').classList.add('hidden');
  const _cbh=$('#copyBtn'); if(_cbh) _cbh.classList.add('hidden');
  setStatus('fb.processing');
  setProgress(0);

  const t0 = performance.now();
  try {
    setProgress(30);
    const result = await runServer();
    setProgress(90);

    state.outBlob = result.blob;
    state.outUrl = URL.createObjectURL(result.blob);
    $('#resultImg').src = state.outUrl;
    $('#compareCut').src = state.outUrl;
    document.getElementById('viewResult').classList.remove('hidden');
    document.getElementById('downloadBtn').classList.remove('hidden');
    const _cb=document.getElementById('copyBtn'); if(_cb) _cb.classList.remove('hidden');
    const ms = Math.round(performance.now() - t0);
    setStatus('fb.done', { ms });
    setProgress(100);
    toast(t('fb.done'), 'ok');
  } catch (err) {
    console.error(err);
    setStatus('error');
    toast(err.message || 'Blur failed', 'err');
  } finally {
    state.busy = false;
    $('#runBtn').disabled = false;
  }
}

/* ---------------------------------------------------------- settings */
function loadSettings() {
  if (state.controlRefs && state.settings) {
    for (const k of Object.keys(state.settings)) {
      try { state.controlRefs.setValue(k, state.settings[k]); } catch {}
    }
  }
}

/* ---------------------------------------------------------- compare slider */
function initCompare() {
  const compare = $('#viewCompare');
  const handle = $('#compareHandle');
  const top = $('#compareTop');
  let active = false;

  function move(evt) {
    const rect = compare.getBoundingClientRect();
    const x = (evt.clientX || evt.touches?.[0]?.clientX) - rect.left;
    const pct = Math.max(0, Math.min(100, (x / rect.width) * 100));
    state.cmpPct = pct;
    handle.style.left = pct + '%';
    top.style.width = pct + '%';
    handle.setAttribute('aria-valuenow', Math.round(pct));
  }

  handle.addEventListener('mousedown', () => { active = true; handle.setAttribute('aria-valuenow', Math.round(state.cmpPct)); });
  window.addEventListener('mouseup', () => { active = false; });
  window.addEventListener('mousemove', (e) => { if (active) move(e); });
  handle.addEventListener('touchstart', () => { active = true; });
  window.addEventListener('touchend', () => { active = false; });
  window.addEventListener('touchmove', (e) => { if (active) move(e.touches[0]); }, { passive: false });

  // Keyboard
  handle.addEventListener('keydown', (e) => {
    let step = 1;
    if (e.key === 'ArrowLeft') { state.cmpPct = Math.max(0, state.cmpPct - step); }
    else if (e.key === 'ArrowRight') { state.cmpPct = Math.min(100, state.cmpPct + step); }
    else if (e.key === 'Home') { state.cmpPct = 0; }
    else if (e.key === 'End') { state.cmpPct = 100; }
    else return;
    e.preventDefault();
    handle.style.left = state.cmpPct + '%';
    top.style.width = state.cmpPct + '%';
    handle.setAttribute('aria-valuenow', Math.round(state.cmpPct));
  });
}

/* ---------------------------------------------------------- view tabs */
function initViewTabs() {
  $('#viewTabs').addEventListener('click', (e) => {
    const btn = e.target.closest('button');
    if (!btn) return;
    const view = btn.dataset.view;
    state.view = view;
    $('#viewOriginal').classList.add('hidden');
    $('#viewResult').classList.add('hidden');
    $('#viewCompare').classList.add('hidden');
    document.getElementById('view' + view.charAt(0).toUpperCase() + view.slice(1)).classList.remove('hidden');
    [...$('#viewTabs').querySelectorAll('button')].forEach(b => b.classList.toggle('active', b === btn));
  });
}

/* ---------------------------------------------------------- keyboard shortcuts */
window.addEventListener('keydown', (e) => {
  if (e.target.tagName === 'INPUT' && e.target.type === 'text') return;
  if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); runBlur(); }
  if ((e.ctrlKey || e.metaKey) && e.key === 's') { e.preventDefault(); $('#downloadBtn').click(); }
});

/* ---------------------------------------------------------- download */
function download() {
  if (!state.outBlob) return;
  downloadBlob(state.outBlob, 'blurred-' + Date.now() + '.png');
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
  const tool = state.registry.tools.find(t => t.id === 'face-blur');
  state.tool = tool || null;
  document.getElementById('toolName').textContent = (tool ? pick(tool, 'name') : '') || 'Face / Plate Blur';
  document.getElementById('toolDesc').textContent = (tool ? pick(tool, 'description') : '') || '';
  document.title = `${(tool ? pick(tool, 'name') : '') || 'Face / Plate Blur'} — ${t('nav.tools')}`;

  // Default settings
  state.settings = {
    detectFaces: true,
    detectPlates: false,
    blurStrength: 25,
  };

  state.controlRefs = renderControls($('#sideControls'), state.tool?.settings || [], state.settings, { onChange: (key, val) => {
    state.settings[key] = val;
  }, });

  $('#fileInput').addEventListener('change', (e) => {
    if (e.target.files[0]) loadFile(e.target.files[0]);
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

  $('#runBtn').addEventListener('click', runBlur);
  $('#downloadBtn').addEventListener('click', download);
  const copyBtn = $('#copyBtn');
  if (copyBtn) copyBtn.addEventListener('click', () => {
    if (state.outBlob) copyBlobToClipboard(state.outBlob);
  });
  $('#resetBtn').addEventListener('click', () => {
    state.settings = { detectFaces: true, detectPlates: false, blurStrength: 25 };
    loadSettings();
  });

  initViewTabs();
  initCompare();

  // Check if server has the model
  try {
    const res = await fetch('/api/health');
    const health = await res.json();
    // yunet may not be listed in health; leave UI enabled (server will report missing model)
    if (health) { /* no-op */ }
  } catch {}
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
