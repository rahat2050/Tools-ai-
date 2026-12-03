/* Tools AI — Background Remover tool page */
import { t, pick, setLang, getLang } from './i18n.js';
import * as store from './store.js';
import { renderControls } from './controls.js';

const $ = (sel, root = document) => root.querySelector(sel);
const MODEL_S = 1024;

const state = {
  registry: null,
  tool: null,
  settings: null,
  bitmap: null, // original ImageBitmap
  origUrl: null,
  mask: null, // Float32Array MODEL_S*MODEL_S
  outBlob: null,
  outUrl: null,
  busy: false,
  view: 'result',
  sessionPromise: null,
  lastMode: null,
  lastMs: 0,
};

function toast(msg, kind) {
  const box = $('#toasts');
  const el = document.createElement('div');
  el.className = 'toast' + (kind ? ' ' + kind : '');
  el.textContent = msg;
  box.appendChild(el);
  setTimeout(() => el.remove(), 3600);
}
function setStatus(key, vars) {
  $('#statusLine').textContent = t(key, vars);
}
function setProgress(pct) {
  $('#progress > div').style.width = Math.max(0, Math.min(100, pct)) + '%';
}

/* ------------------------------------------------------- environment probes */
function localCapable() {
  return typeof SharedArrayBuffer !== 'undefined' && !!globalThis.crossOriginIsolated;
}
function threadCount(choice) {
  if (choice && choice !== 'auto') return Number(choice);
  const hc = navigator.hardwareConcurrency || 2;
  return Math.max(1, Math.min(4, hc));
}

/* ------------------------------------------------------- local ORT engine */
async function getLocalSession(onModelProgress) {
  if (!state.sessionPromise) {
    state.sessionPromise = (async () => {
      const ort = await import('/vendor/ort.wasm.bundle.min.mjs');
      ort.env.wasm.wasmPaths = { mjs: '/v1/ort-wasm-simd-threaded.mjs', wasm: '/v1/' };
      ort.env.wasm.numThreads = threadCount(state.settings.threads);
      const bytes = await store.fetchModelBytes(onModelProgress, store.getGlobal('cacheModel') !== false);
      const session = await ort.InferenceSession.create(new Uint8Array(bytes));
      return { ort, session };
    })().catch((err) => {
      state.sessionPromise = null;
      throw err;
    });
  }
  return state.sessionPromise;
}

async function runLocal(onProgress) {
  const { ort, session } = await getLocalSession(onProgress);
  const data = preprocessRGBA(currentRGBA());
  const out = await session.run({ input: new ort.Tensor('float32', data, [1, 3, MODEL_S, MODEL_S]) }, ['output']);
  return Float32Array.from(out.output.data);
}

/* current image stretched to MODEL_S², as RGBA Uint8ClampedArray */
let preCanvas = null;
function currentRGBA() {
  if (!preCanvas) {
    preCanvas = document.createElement('canvas');
    preCanvas.width = MODEL_S;
    preCanvas.height = MODEL_S;
  }
  const ctx = preCanvas.getContext('2d', { willReadFrequently: true });
  ctx.clearRect(0, 0, MODEL_S, MODEL_S);
  ctx.drawImage(state.bitmap, 0, 0, MODEL_S, MODEL_S);
  return ctx.getImageData(0, 0, MODEL_S, MODEL_S).data;
}
function preprocessRGBA(rgba) {
  const data = new Float32Array(3 * MODEL_S * MODEL_S);
  const n = MODEL_S * MODEL_S;
  for (let i = 0; i < n; i++) {
    data[i] = rgba[i * 4] / 255;
    data[n + i] = rgba[i * 4 + 1] / 255;
    data[2 * n + i] = rgba[i * 4 + 2] / 255;
  }
  return data;
}

/* ------------------------------------------------------- server inference */
async function runServer() {
  const rgba = currentRGBA();
  const res = await fetch('/api/infer/remove-bg?w=' + MODEL_S + '&h=' + MODEL_S, {
    method: 'POST',
    headers: { 'Content-Type': 'application/octet-stream' },
    body: rgba,
  });
  if (!res.ok) {
    let msg = 'HTTP ' + res.status;
    try {
      msg = (await res.json()).error || msg;
    } catch {}
    throw new Error(msg);
  }
  const buf = await res.arrayBuffer();
  const u16 = new Uint16Array(buf);
  const mask = new Float32Array(MODEL_S * MODEL_S);
  for (let i = 0; i < mask.length; i++) mask[i] = u16[i] / 65535;
  return mask;
}

/* ------------------------------------------------------- mask -> alpha -> output */
function buildAlphaCanvas() {
  const s = state.settings;
  const mask = state.mask;
  const alpha = new Uint8ClampedArray(MODEL_S * MODEL_S);
  const th = s.threshold;
  const f = Math.max(0.004, s.feather);
  const lo = th - f;
  const hi = th + f;
  const g = s.gamma;
  for (let i = 0; i < mask.length; i++) {
    let x = (mask[i] - lo) / (hi - lo);
    x = x < 0 ? 0 : x > 1 ? 1 : x;
    x = x * x * (3 - 2 * x); // smoothstep
    if (g !== 1) x = Math.pow(x, g);
    alpha[i] = x * 255;
  }
  const cv = document.createElement('canvas');
  cv.width = MODEL_S;
  cv.height = MODEL_S;
  const ctx = cv.getContext('2d');
  const img = ctx.createImageData(MODEL_S, MODEL_S);
  for (let i = 0; i < alpha.length; i++) {
    const v = alpha[i];
    img.data[i * 4] = 255;
    img.data[i * 4 + 1] = 255;
    img.data[i * 4 + 2] = 255;
    img.data[i * 4 + 3] = v;
  }
  ctx.putImageData(img, 0, 0);
  return cv;
}

function targetSize() {
  const w = state.bitmap.width;
  const h = state.bitmap.height;
  const cap = state.settings.maxScale;
  if (cap === 'original') return { w, h };
  const max = Number(cap);
  const scale = Math.min(1, max / Math.max(w, h));
  return { w: Math.max(1, Math.round(w * scale)), h: Math.max(1, Math.round(h * scale)) };
}

function composite() {
  const { w, h } = targetSize();
  const cv = document.createElement('canvas');
  cv.width = w;
  cv.height = h;
  const ctx = cv.getContext('2d');
  const bg = state.settings.background;
  if (bg !== 'transparent') {
    ctx.fillStyle = bg === 'white' ? '#ffffff' : bg === 'black' ? '#000000' : state.settings.bgColor || '#16a34a';
    ctx.fillRect(0, 0, w, h);
  }
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(state.bitmap, 0, 0, w, h);
  ctx.globalCompositeOperation = 'destination-in';
  ctx.drawImage(buildAlphaCanvas(), 0, 0, w, h);
  ctx.globalCompositeOperation = 'source-over';
  return cv;
}

function hexToRgb(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex || '');
  return m ? m[1] : '16a34a';
}

async function renderOutput() {
  if (!state.mask || !state.bitmap) return;
  const cv = composite();
  const fmt = state.settings.format;
  const mime = fmt === 'jpeg' ? 'image/jpeg' : fmt === 'webp' ? 'image/webp' : 'image/png';
  const blob = await new Promise((res) => cv.toBlob(res, mime, state.settings.quality));
  if (state.outUrl) URL.revokeObjectURL(state.outUrl);
  state.outBlob = blob;
  state.outUrl = URL.createObjectURL(blob);
  $('#resultImg').src = state.outUrl;
  $('#compareCut').src = state.outUrl;
  $('#compareOrig').src = state.origUrl;
  $('#downloadBtn').classList.remove('hidden');
  $('#downloadBtn').textContent = t('rb.download') + ` (${(blob.size / 1024).toFixed(0)} KB ${fmt.toUpperCase()})`;
  $('#viewTabs').classList.remove('hidden');
  setView(state.view);
}

function setView(v) {
  state.view = v;
  for (const b of document.querySelectorAll('#viewTabs button')) b.classList.toggle('active', b.dataset.view === v);
  $('#viewOriginal').classList.toggle('hidden', v !== 'original');
  $('#viewResult').classList.toggle('hidden', v !== 'result');
  $('#viewCompare').classList.toggle('hidden', v !== 'compare');
  if (v === 'compare') applyCmp();
}

function applyCmp() {
  const pct = state.cmpPct ?? 50;
  $('#compareTop').style.clipPath = `inset(0 ${100 - pct}% 0 0)`;
  $('#compareHandle').style.left = pct + '%';
}

/* ------------------------------------------------------- run pipeline */
async function run() {
  if (!state.bitmap) return toast(t('rb.err.noImage'), 'err');
  if (state.busy) return;
  if (state.settings.runMode === 'local' && !localCapable()) {
    return toast(t('rb.err.localUnavailable'), 'err');
  }
  state.busy = true;
  $('#runBtn').disabled = true;
  setProgress(0);
  try {
    const mode = state.settings.runMode;
    let mask = null;
    let usedMode = mode;
    const t0 = performance.now();
    if (mode !== 'server') {
      if (mode === 'local' || localCapable()) {
        try {
          setStatus('rb.status.running', { mode: 'local WASM' });
          setProgress(30);
          mask = await runLocal((p) => setProgress(10 + p * 0.6));
          setProgress(90);
        } catch (err) {
          if (mode === 'local') throw err;
          console.warn('local inference failed, falling back to server:', err);
          toast(t('rb.status.fallback'));
          usedMode = 'server';
        }
      }
    }
    if (!mask || usedMode === 'server') {
      setStatus('rb.status.running', { mode: 'server API' });
      setProgress(70);
      mask = await runServer();
    }
    state.mask = mask;
    state.lastMode = usedMode;
    state.lastMs = Math.round(performance.now() - t0);
    setProgress(100);
    setStatus('rb.status.done', { ms: state.lastMs, mode: usedMode === 'local' ? `local WASM · ${threadCount(state.settings.threads)} threads` : 'server API' });
    await renderOutput();
    setTimeout(() => setProgress(0), 900);
  } catch (err) {
    console.error(err);
    const key = state.settings.runMode === 'server' ? 'rb.err.server' : 'rb.err.local';
    toast(t(key, { msg: err.message || String(err) }), 'err');
    setStatus('rb.status.idle');
    setProgress(0);
  } finally {
    state.busy = false;
    $('#runBtn').disabled = false;
  }
}

/* ------------------------------------------------------- image loading */
async function loadFile(file) {
  if (!file || !/^image\/(png|jpeg|jpg|webp)$/.test(file.type)) return toast(t('rb.notImage'), 'err');
  if (file.size > 40 * 1024 * 1024) return toast(t('rb.fileTooBig'), 'err');
  const bmp = await createImageBitmap(file);
  if (bmp.width * bmp.height > 40_000_000) return toast(t('rb.fileTooBig'), 'err');
  installImage(bmp);
  toast(pick({ name: file.name }, 'name'), 'ok');
}
function installImage(bmp) {
  state.bitmap = bmp;
  state.mask = null;
  state.outBlob = null;
  if (state.origUrl) URL.revokeObjectURL(state.origUrl);
  const cv = document.createElement('canvas');
  cv.width = bmp.width;
  cv.height = bmp.height;
  cv.getContext('2d').drawImage(bmp, 0, 0);
  cv.toBlob((b) => {
    state.origUrl = URL.createObjectURL(b);
    $('#originalImg').src = state.origUrl;
    $('#compareOrig').src = state.origUrl;
  }, 'image/png');
  $('#dropzone').classList.add('hidden');
  $('#workspace').classList.remove('hidden');
  setView('original');
  $('#downloadBtn').classList.add('hidden');
  $('#viewTabs').classList.add('hidden');
  setStatus('rb.status.idle');
}

/* ------------------------------------------------------- boot */
async function boot() {
  store.loadAll();
  document.documentElement.dataset.theme = store.getGlobal('theme') === 'dark' ? 'dark' : 'light';
  setLang(store.getGlobal('lang') || 'en');

  const registry = await store.getRegistry();
  state.registry = registry;
  state.tool = registry.tools.find((x) => x.id === 'remove-bg');
  $('#langBtn').textContent = getLang() === 'bn' ? 'EN' : 'বাং';
  $('#langBtn').addEventListener('click', () => {
    store.setGlobal('lang', getLang() === 'bn' ? 'en' : 'bn');
    location.reload();
  });
  $('#themeBtn').addEventListener('click', () => {
    const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    store.setGlobal('theme', next);
    document.documentElement.dataset.theme = next;
  });
  if (!store.isToolEnabled('remove-bg')) {
    document.body.innerHTML = `<div class="wrap" style="padding:4rem 20px"><h1>😴</h1><p>${t('tools.disabled')}</p><p><a href="/">← ${t('tool.back')}</a></p></div>`;
    return;
  }
  state.settings = store.effectiveSettings(state.tool);

  document.title = `${pick(state.tool, 'name')} — ${registry.service.name}`;
  $('#toolName').textContent = pick(state.tool, 'name');
  $('#toolDesc').textContent = pick(state.tool, 'description');
  for (const el of document.querySelectorAll('[data-i18n]')) el.textContent = t(el.dataset.i18n);

  // sidebar controls
  const ctrl = renderControls($('#sideControls'), state.tool.settings, state.settings, {
    onChange: (key, value) => {
      store.setToolSetting('remove-bg', key, value);
      if (!['runMode', 'threads'].includes(key)) renderOutput().catch(console.error);
    },
  });
  // presets
  const presetRow = $('#presetRow');
  for (const p of state.tool.presets || []) {
    const b = document.createElement('button');
    b.className = 'iconbtn';
    b.textContent = pick(p, 'label');
    b.addEventListener('click', () => {
      store.setToolSettings('remove-bg', p.values);
      Object.assign(state.settings, p.values);
      for (const [k, v] of Object.entries(p.values)) ctrl.setValue(k, v);
      renderOutput().catch(console.error);
    });
    presetRow.appendChild(b);
  }
  const resetBtn = $('#resetBtn');
  resetBtn.addEventListener('click', () => {
    store.resetTool('remove-bg');
    state.settings = store.effectiveSettings(state.tool);
    $('#sideControls').innerHTML = '';
    renderControls($('#sideControls'), state.tool.settings, state.settings, {
      onChange: (key, value) => {
        store.setToolSetting('remove-bg', key, value);
        if (!['runMode', 'threads'].includes(key)) renderOutput().catch(console.error);
      },
    });
    renderOutput().catch(console.error);
  });

  // dropzone + paste
  const dz = $('#dropzone');
  const fi = $('#fileInput');
  dz.addEventListener('click', () => fi.click());
  fi.addEventListener('change', () => loadFile(fi.files[0]));
  for (const ev of ['dragover', 'dragenter']) dz.addEventListener(ev, (e) => { e.preventDefault(); dz.classList.add('drag'); });
  for (const ev of ['dragleave', 'drop']) dz.addEventListener(ev, (e) => { e.preventDefault(); dz.classList.remove('drag'); });
  dz.addEventListener('drop', (e) => loadFile(e.dataTransfer.files[0]));
  window.addEventListener('paste', (e) => {
    for (const item of e.clipboardData?.items || []) {
      if (item.type.startsWith('image/')) {
        loadFile(item.getAsFile());
        toast(t('rb.paste'), 'ok');
        break;
      }
    }
  });

  // view tabs
  for (const b of document.querySelectorAll('#viewTabs button')) {
    b.addEventListener('click', () => setView(b.dataset.view));
  }

  // compare slider
  const cmp = $('#viewCompare');
  const move = (clientX) => {
    const r = cmp.getBoundingClientRect();
    if (!r.width) return;
    state.cmpPct = Math.max(0, Math.min(100, ((clientX - r.left) / r.width) * 100));
    applyCmp();
  };
  let dragging = false;
  cmp.addEventListener('pointerdown', (e) => { dragging = true; move(e.clientX); });
  window.addEventListener('pointermove', (e) => dragging && move(e.clientX));
  window.addEventListener('pointerup', () => (dragging = false));
  applyCmp();

  // actions
  $('#runBtn').addEventListener('click', run);
  $('#downloadBtn').addEventListener('click', () => {
    if (!state.outBlob) return;
    const a = document.createElement('a');
    const ext = state.settings.format === 'jpeg' ? 'jpg' : state.settings.format;
    a.href = state.outUrl;
    a.download = `background-removed-${Date.now()}.${ext}`;
    a.click();
  });
  window.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); run(); }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); $('#downloadBtn').click(); }
  });

  if (store.getGlobal('cacheModel') === false) {
    const warn = document.createElement('div');
    warn.className = 'hint';
    warn.style.color = 'var(--warn)';
    warn.textContent = '⚠ ' + t('rb.cacheOff');
    $('#sideControls').appendChild(warn);
  }
  const iso = localCapable();
  const envLine = document.createElement('div');
  envLine.className = 'statusline';
  envLine.textContent = iso ? 'env: cross-origin isolated → local WASM available' : 'env: not isolated → server mode recommended';
  $('#sideControls').appendChild(envLine);

  setStatus('rb.status.idle');
}

boot().catch((e) => {
  console.error(e);
  toast('boot failed: ' + e.message, 'err');
});