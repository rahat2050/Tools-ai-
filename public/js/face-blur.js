/* Tools AI — Face / Plate Blur tool page */
import { t, pick, setLang, getLang } from './i18n.js';
import * as store from './store.js';
import { renderControls } from './controls.js';

const $ = (sel, root = document) => root.querySelector(sel);

/* Translate the static markup and restore the saved theme. Until now every tool page
   fetched Bengali strings but only the dynamic controls were ever translated. */
function sweepI18n() {
  for (const el of document.querySelectorAll('[data-i18n]')) {
    const key = el.dataset.i18n;
    const text = t(key);
    if (text !== key) el.textContent = text;
  }
  for (const el of document.querySelectorAll('[data-i18n-aria]')) el.setAttribute('aria-label', t(el.dataset.i18nAria));
}
function bootChrome() {
  store.loadAll();
  setLang(store.getGlobal('lang') || 'en');
  document.documentElement.dataset.theme = store.getGlobal('theme') === 'dark' ? 'dark' : 'light';
  sweepI18n();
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
  store.registerSW();
}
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
function toast(msg, kind) {
  const box = $('#toasts');
  const el = document.createElement('div');
  el.className = 'toast' + (kind ? ' ' : '');
  if (kind) el.classList.add(kind);
  el.textContent = msg;
  el.setAttribute('role', 'alert');
  el.setAttribute('aria-live', 'polite');
  box.appendChild(el);
  setTimeout(() => el.remove(), 3600);
}
function setStatus(key, vars) {
  const msg = t(key, vars);
  const el = document.getElementById('statusLine');
  if (el) el.textContent = msg;
  return msg;
}
/** Status line + a toast, so a change is never silent. */
function notifyStatus(key, vars) {
  toast(setStatus(key, vars), 'ok');
}
function setProgress(pct) {
  const bar = $('#progress > div');
  bar.style.width = Math.max(0, Math.min(100, pct)) + '%';
  const prog = $('#progress');
  prog.setAttribute('aria-valuenow', Math.round(Math.max(0, Math.min(100, pct))));
  prog.setAttribute('aria-label', t('a11y.progress', { pct: Math.round(pct) }));
}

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
  document.getElementById('modelNotice').classList.add('hidden');
  setStatus('status.idle');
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
  // The model notice is hidden by default in HTML; server will tell us if model exists
  // For now, show it since we don't have yunet.onnx
  notice.classList.remove('hidden');
  $('#runBtn').disabled = true;
  setStatus('fb.modelNeeded');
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
    const ms = Math.round(performance.now() - t0);
    setStatus('fb.done', { ms });
    setProgress(100);
  } catch (err) {
    console.error(err);
    setStatus('status.error');
    toast(err.message || 'Blur failed', 'err');
  } finally {
    state.busy = false;
    $('#runBtn').disabled = false;
  }
}

/* ---------------------------------------------------------- settings */
function loadSettings() {
  const s = state.settings;
  $('#detectFaces').checked = s.detectFaces;
  $('#detectPlates').checked = s.detectPlates;
  { const _el = document.getElementById('blurStrength'); if (_el) _el.value = s.blurStrength; }
  { const _el = document.getElementById('blurStrengthVal'); if (_el) _el.textContent = s.blurStrength + 'px'; }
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
  const url = URL.createObjectURL(state.outBlob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'blurred-' + Date.now() + '.png';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

/* ---------------------------------------------------------- boot */
async function boot() {
  bootChrome();
  state.registry = await store.getRegistry();
  const tool = state.registry.tools.find(t => t.id === 'face-blur');
  state.tool = tool || null;
  document.getElementById('toolName').textContent = tool?.name || 'Face / Plate Blur';
  document.getElementById('toolDesc').textContent = tool?.description || '';
  document.title = `${tool?.name || 'Face / Plate Blur'} — ${t('nav.tools')}`;

  // The tool is registered as `planned` because the detector model is not shipped yet.
  // Say so on the page instead of letting the user upload and wait for a 400.
  if (state.tool && state.tool.status !== 'available') {
    const notice = document.getElementById('toolDesc');
    if (notice) {
      const warn = document.createElement('span');
      warn.className = 'badge soon';
      warn.style.marginLeft = '8px';
      warn.textContent = t('tools.soon');
      notice.appendChild(warn);
    }
    const dz = $('#dropzone');
    if (dz) {
      dz.setAttribute('aria-disabled', 'true');
      dz.insertAdjacentHTML('beforeend',
        '<p class="sub" style="margin-top:8px">' + t('fb.notReady') + '</p>');
    }
  }

  // Default settings
  state.settings = {
    detectFaces: true,
    detectPlates: false,
    blurStrength: 25,
  };

  // renderControls(container, schema, values, opts)
  renderControls($('#sideControls'), state.tool?.settings || [], state.settings, {
    onChange: (key, val) => { state.settings[key] = val; },
  });

  $('#detectFaces').addEventListener('change', (e) => { state.settings.detectFaces = e.target.checked; });
  $('#detectPlates').addEventListener('change', (e) => { state.settings.detectPlates = e.target.checked; });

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
    if (health.models && health.models.includes('yunet')) {
      $('#modelNotice').classList.add('hidden');
      $('#runBtn').disabled = false;
      setStatus('status.idle');
    }
  } catch {}
}

boot().catch((e) => { console.error(e); toast('Failed to load tool', 'err'); });
