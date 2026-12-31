/* Tools AI — Face / Plate Blur tool page */
import { t, pick, setLang, getLang } from './i18n.js';
import * as store from './store.js';
import { mountRocketProgress } from './rocket-progress.js';
import { renderControls } from './controls.js';
import { ensureServerConsent } from './server-consent.js';

import { decodeImage } from './image-input.js';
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
  mountRocketProgress();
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
  controls: null,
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
  if (!file || !/^image\/(png|jpeg|webp)$/.test(file.type)) {
    toast(t('batch.readError'), 'err');
    return;
  }
  try {
    const bitmap = await decodeImage(file);
    state.bitmap?.close?.();
    if (state.origUrl) URL.revokeObjectURL(state.origUrl);
    if (state.outUrl) URL.revokeObjectURL(state.outUrl);
    state.bitmap = bitmap;
    state.outBlob = null;
    state.outUrl = null;
    state.origUrl = URL.createObjectURL(file);
    $('#originalImg').src = state.origUrl;
    $('#resultImg').src = state.origUrl;
    $('#compareOrig').src = state.origUrl;
    $('#compareCut').src = state.origUrl;
    document.getElementById('viewTabs').classList.remove('hidden');
    document.getElementById('workspace').classList.remove('hidden');
    document.getElementById('downloadBtn').classList.add('hidden');
    document.getElementById('viewResult').classList.add('hidden');
    document.getElementById('viewCompare').classList.add('hidden');
    document.getElementById('viewOriginal').classList.remove('hidden');
    state.view = 'original';
    setStatus('status.idle');
    setProgress(0);
    checkModelAvailable();
  } catch (error) {
    console.error(error);
    toast(t('batch.readError'), 'err');
  }
}

/* ---------------------------------------------------------- model check */
function checkModelAvailable() {
  $('#modelNotice').classList.add('hidden');
  $('#runBtn').disabled = !state.bitmap || state.busy;
}

/* ---------------------------------------------------------- server inference */
async function runServer() {
  if (!ensureServerConsent()) throw Object.assign(new Error(t('privacy.cancelled')), { code: 'CONSENT_DECLINED' });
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
  if (!state.bitmap || state.busy) return;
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

    if (state.outUrl) URL.revokeObjectURL(state.outUrl);
    state.outBlob = result.blob;
    state.outUrl = URL.createObjectURL(result.blob);
    $('#resultImg').src = state.outUrl;
    $('#compareCut').src = state.outUrl;
    document.getElementById('viewResult').classList.remove('hidden');
    document.getElementById('viewOriginal').classList.add('hidden');
    document.getElementById('viewCompare').classList.add('hidden');
    state.view = 'result';
    document.getElementById('downloadBtn').classList.remove('hidden');
    const ms = Math.round(performance.now() - t0);
    setStatus('fb.done', { ms });
    setProgress(100);
  } catch (err) {
    console.error(err);
    setStatus(err.code === 'CONSENT_DECLINED' ? 'privacy.cancelled' : 'status.error');
    toast(err.code === 'CONSENT_DECLINED' ? err.message : (err.message || t('fb.error')), 'err');
    setProgress(0);
  } finally {
    state.busy = false;
    $('#runBtn').disabled = !state.bitmap;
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
  const cachedTool = state.registry.tools.find(t => t.id === 'face-blur');
  // Do not trust a stale local registry for a privacy upload. If the live
  // registry cannot be read, force the page into its planned/disabled state.
  let liveTool = null;
  try {
    const live = await fetch('/api/tools', { cache: 'no-store' });
    if (live.ok) liveTool = (await live.json()).tools?.find(t => t.id === 'face-blur') || null;
  } catch {}
  const tool = liveTool || (cachedTool ? { ...cachedTool, status: 'planned' } : null);
  state.tool = tool || { id: 'face-blur', status: 'planned', settings: [] };
  document.getElementById('toolName').textContent = pick(state.tool, 'name') || 'Face / Plate Blur';
  document.getElementById('toolDesc').textContent = pick(state.tool, 'description') || '';
  document.title = `${pick(state.tool, 'name') || 'Face / Plate Blur'} — ${t('nav.tools')}`;

  state.settings = store.effectiveSettings(state.tool);
  state.controls = renderControls($('#sideControls'), state.tool.settings || [], state.settings, {
    onChange: (key, value) => {
      state.settings[key] = value;
      store.setToolSetting('face-blur', key, value);
      if (state.outBlob) {
        state.outBlob = null;
        if (state.outUrl) URL.revokeObjectURL(state.outUrl);
        state.outUrl = null;
        $('#downloadBtn').classList.add('hidden');
        setStatus('fb.settingsChanged');
      }
    },
  });

  // Keep this page fail-closed while the detector quality gate is open. The
  // server route remains available for validation, but a planned privacy tool
  // must not accept a private image from the public UI.
  if (state.tool.status !== 'available') {
    const notice = $('#modelNotice');
    notice.classList.remove('hidden');
    $('#runBtn').disabled = true;
    $('#fileInput').disabled = true;
    $('#resetBtn').disabled = true;
    $('#sideControls').querySelectorAll('input, select').forEach(control => { control.disabled = true; });
    const dz = $('#dropzone');
    dz.setAttribute('aria-disabled', 'true');
    dz.tabIndex = -1;
    setStatus('fb.modelNeeded');
    return;
  }

  const input = $('#fileInput');
  const dz = $('#dropzone');
  input.disabled = false;
  dz.removeAttribute('aria-disabled');
  dz.addEventListener('click', () => input.click());
  dz.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); input.click(); }
  });
  input.addEventListener('change', () => {
    const file = input.files?.[0];
    input.value = '';
    if (file) void loadFile(file);
  });
  dz.addEventListener('dragover', (event) => { event.preventDefault(); dz.style.borderColor = 'var(--accent)'; });
  dz.addEventListener('dragleave', () => { dz.style.borderColor = ''; });
  dz.addEventListener('drop', (event) => {
    event.preventDefault();
    dz.style.borderColor = '';
    const file = event.dataTransfer?.files?.[0];
    if (file) void loadFile(file);
  });
  window.addEventListener('paste', (event) => {
    if (event.target?.closest?.('input, textarea, [contenteditable="true"]')) return;
    const item = Array.from(event.clipboardData?.items || []).find(entry => /^image\/(png|jpeg|webp)$/.test(entry.type));
    const file = item?.getAsFile();
    if (file) void loadFile(file);
  });

  $('#resetBtn').disabled = false;
  $('#resetBtn').addEventListener('click', () => {
    store.resetTool('face-blur');
    state.settings = store.effectiveSettings(state.tool);
    for (const [key, value] of Object.entries(state.settings)) state.controls?.setValue(key, value);
    if (state.outUrl) URL.revokeObjectURL(state.outUrl);
    state.outBlob = null;
    state.outUrl = null;
    $('#downloadBtn').classList.add('hidden');
    setStatus('status.idle');
  });

  $('#runBtn').addEventListener('click', runBlur);
  $('#downloadBtn').addEventListener('click', download);
  checkModelAvailable();
  initViewTabs();
  initCompare();
}

window.addEventListener('pagehide', () => {
  state.bitmap?.close?.();
  if (state.origUrl) URL.revokeObjectURL(state.origUrl);
  if (state.outUrl) URL.revokeObjectURL(state.outUrl);
});

boot().catch((e) => { console.error(e); toast(t('err.loadTool'), 'err'); });
