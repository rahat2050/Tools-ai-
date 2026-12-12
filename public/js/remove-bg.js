/* Tools AI — Background Remover tool page (single image + batch mode) */
import { t, pick, setLang, getLang } from './i18n.js';
import * as store from './store.js';
import { renderControls } from './controls.js';
import { makeZip } from './zip.js';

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
  mask: null,
  outBlob: null,
  outUrl: null,
  busy: false,
  view: 'result',
  sessionPromise: null,
  cmpPct: 50,
  batch: { items: [], running: false },
};

/* ---------------------------------------------------------- ui helpers */
function toast(msg, kind) {
  const box = $('#toasts');
  const el = document.createElement('div');
  el.className = 'toast' + (kind ? ' ' + kind : '');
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

/* ---------------------------------------------------------- environment */
/** Threaded WASM needs SharedArrayBuffer, which needs cross-origin isolation.
 *  Hidden iframe previews are usually NOT isolated, so this is checked, not assumed. */
function localCapable() {
  return typeof SharedArrayBuffer !== 'undefined' && !!globalThis.crossOriginIsolated;
}
function threadCount(choice) {
  if (choice && choice !== 'auto') return Number(choice);
  const hc = navigator.hardwareConcurrency || 2;
  return Math.max(1, Math.min(4, hc));
}

/* ---------------------------------------------------------- local ORT engine */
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

let preCanvas = null;
function currentRGBA(bitmap) {
  if (!preCanvas) {
    preCanvas = document.createElement('canvas');
    preCanvas.width = MODEL_S;
    preCanvas.height = MODEL_S;
  }
  const ctx = preCanvas.getContext('2d', { willReadFrequently: true });
  ctx.clearRect(0, 0, MODEL_S, MODEL_S);
  ctx.drawImage(bitmap, 0, 0, MODEL_S, MODEL_S);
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

async function runLocal(onProgress) {
  const { ort, session } = await getLocalSession(onProgress);
  const data = preprocessRGBA(currentRGBA(state.bitmap));
  const out = await session.run({ input: new ort.Tensor('float32', data, [1, 3, MODEL_S, MODEL_S]) }, ['output']);
  return Float32Array.from(out.output.data);
}

/* ---------------------------------------------------------- server inference */
async function runServer() {
  const rgba = currentRGBA(state.bitmap);
  const s = state.settings;
  const qs = new URLSearchParams({
    w: MODEL_S,
    h: MODEL_S,
    threshold: s.threshold,
    feather: s.feather,
    gamma: s.gamma,
    matting: s.matting ? '1' : '0',
    decontaminate: s.decontaminate ? '1' : '0',
  });
  const res = await fetch('/api/infer/remove-bg?' + qs.toString(), {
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
  const ct = res.headers.get('content-type') || '';
  if (ct.includes('image/png')) {
    const blob = await res.blob();
    return { mask: null, compositedBlob: blob };
  }
  const buf = await res.arrayBuffer();
  const u16 = new Uint16Array(buf);
  const mask = new Float32Array(MODEL_S * MODEL_S);
  for (let i = 0; i < mask.length; i++) mask[i] = u16[i] / 65535;
  return { mask, compositedBlob: null };
}

/** Run inference for `bitmap` using current execution settings. Returns {mask, mode, ms}. */
async function inferMask(bitmap, onProgress) {
  state.bitmap = bitmap;
  const mode = state.settings.runMode;
  const t0 = performance.now();
  let mask = null;
  let usedMode = mode;
  if (mode !== 'server' && (mode === 'local' || localCapable())) {
    try {
      if (onProgress) onProgress('local');
      mask = await runLocal((p) => onProgress && onProgress('local', p));
      usedMode = 'local';
    } catch (err) {
      if (mode === 'local') throw err;
      console.warn('local inference failed, falling back to server:', err);
      usedMode = 'server';
    }
  }
  let compositedBlob = null;
  if (!mask) {
    if (onProgress) onProgress('server');
    const serverResult = await runServer();
    if (serverResult.compositedBlob) {
      compositedBlob = serverResult.compositedBlob;
      mask = null;
    } else {
      mask = serverResult.mask;
    }
  }
  state.bitmap = bitmap;
  return { mask, compositedBlob, mode: usedMode, ms: Math.round(performance.now() - t0) };
}

/* ---------------------------------------------------------- mask -> output */
const bgCache = new WeakMap();
function estimateBackground(bitmap) {
  if (bgCache.has(bitmap)) return bgCache.get(bitmap);
  const w = bitmap.width;
  const h = bitmap.height;
  const band = Math.max(4, Math.round(Math.min(w, h) * 0.03));
  const cv = document.createElement('canvas');
  cv.width = w;
  cv.height = h;
  const ctx = cv.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(bitmap, 0, 0);
  const strips = [
    ctx.getImageData(0, 0, w, band),
    ctx.getImageData(0, h - band, w, band),
    ctx.getImageData(0, 0, band, h),
    ctx.getImageData(w - band, 0, band, h),
  ];
  let r = 0, g = 0, b = 0, n = 0;
  for (const s of strips) {
    for (let i = 0; i < s.data.length; i += 4) {
      r += s.data[i]; g += s.data[i + 1]; b += s.data[i + 2]; n++;
    }
  }
  const bg = [r / n, g / n, b / n];
  bgCache.set(bitmap, bg);
  return bg;
}

function buildAlphaCanvas(mask) {
  const s = state.settings;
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
    img.data[i * 4] = 255;
    img.data[i * 4 + 1] = 255;
    img.data[i * 4 + 2] = 255;
    img.data[i * 4 + 3] = alpha[i];
  }
  ctx.putImageData(img, 0, 0);
  return cv;
}

function targetSizeFor(bitmap) {
  const w = bitmap.width;
  const h = bitmap.height;
  const cap = state.settings.maxScale;
  if (cap === 'original') return { w, h };
  const max = Number(cap);
  const scale = Math.min(1, max / Math.max(w, h));
  return { w: Math.max(1, Math.round(w * scale)), h: Math.max(1, Math.round(h * scale)) };
}

/** Remove background-colour fringe from semi-transparent edge pixels. */
function decontaminate(ctx, w, h, bitmap) {
  const B = estimateBackground(bitmap);
  const img = ctx.getImageData(0, 0, w, h);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const a = d[i + 3] / 255;
    if (a <= 0.03 || a >= 0.97) continue;
    for (let c = 0; c < 3; c++) {
      const v = (d[i + c] - B[c] * (1 - a)) / a;
      d[i + c] = v < 0 ? 0 : v > 255 ? 255 : v;
    }
  }
  ctx.putImageData(img, 0, 0);
}

function compositeFor(bitmap, mask) {
  const { w, h } = targetSizeFor(bitmap);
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
  ctx.drawImage(bitmap, 0, 0, w, h);
  ctx.globalCompositeOperation = 'destination-in';
  ctx.drawImage(buildAlphaCanvas(mask), 0, 0, w, h);
  ctx.globalCompositeOperation = 'source-over';
  if (state.settings.decontaminate) decontaminate(ctx, w, h, bitmap);
  return cv;
}

async function blobFor(bitmap, mask) {
  const cv = compositeFor(bitmap, mask);
  const fmt = state.settings.format;
  const mime = fmt === 'jpeg' ? 'image/jpeg' : fmt === 'webp' ? 'image/webp' : 'image/png';
  return new Promise((res) => cv.toBlob(res, mime, state.settings.quality));
}

function extFor(fmt) {
  return fmt === 'jpeg' ? 'jpg' : fmt;
}

/* ---------------------------------------------------------- single-image view */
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

async function renderOutput() {
  if (!state.bitmap) return;
  let blob;
  if (state.compositedBlob) {
    // Server already composited an RGBA8 PNG with matting/decontamination.
    blob = state.compositedBlob;
  } else if (state.mask) {
    blob = await blobFor(state.bitmap, state.mask);
  } else {
    return;
  }
  if (state.outUrl) URL.revokeObjectURL(state.outUrl);
  state.outBlob = blob;
  state.outUrl = URL.createObjectURL(blob);
  $('#resultImg').src = state.outUrl;
  $('#compareCut').src = state.outUrl;
  $('#downloadBtn').classList.remove('hidden');
  $('#downloadBtn').textContent = `${t('rb.download')} (${(blob.size / 1024).toFixed(0)} KB ${state.settings.format.toUpperCase()})`;
  $('#viewTabs').classList.remove('hidden');
  setView(state.view);
}

/* ---------------------------------------------------------- single run */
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
    const { mask, compositedBlob, mode, ms } = await inferMask(state.bitmap, (m, p) => {
      setStatus('rb.status.running', { mode: m === 'local' ? 'local WASM' : 'server API' });
      setProgress(m === 'local' ? 10 + (p || 0) * 0.6 : 70);
    });
    state.mask = mask;
    state.compositedBlob = compositedBlob || null;
    setProgress(100);
    setStatus('rb.status.done', {
      ms,
      mode: mode === 'local' ? `local WASM · ${threadCount(state.settings.threads)} threads` : 'server API',
    });
    store.recordTelemetry('mattingRequests');
    store.recordTelemetry('decontaminateRequests');
    store.recordInferMs(ms, 'remove-bg');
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

/* ---------------------------------------------------------- batch mode */
function renderBatch() {
  const panel = $('#batchPanel');
  const grid = $('#batchGrid');
  if (!state.batch.items.length) {
    panel.classList.add('hidden');
    return;
  }
  panel.classList.remove('hidden');
  grid.innerHTML = '';
  const done = state.batch.items.filter((i) => i.blobUrl).length;
  $('#batchProgress').textContent = `${done}/${state.batch.items.length} · ${state.batch.running ? t('rb.batch.running') : ''}`;
  $('#zipBtn').classList.toggle('hidden', done === 0);
  for (const item of state.batch.items) {
    const card = document.createElement('div');
    card.className = 'bitem';
    const thumb = document.createElement('img');
    thumb.className = 'bthumb checker';
    thumb.src = item.blobUrl || item.thumbUrl;
    card.appendChild(thumb);
    const meta = document.createElement('div');
    meta.className = 'bmeta';
    const nm = document.createElement('div');
    nm.className = 'bname';
    nm.textContent = item.name;
    nm.title = item.name;
    const st = document.createElement('div');
    st.className = 'bstatus ' + item.status;
    st.textContent = item.status === 'done' ? '✓' : item.status === 'error' ? '✗ ' + (item.err || '') : item.status;
    meta.appendChild(nm);
    meta.appendChild(st);
    card.appendChild(meta);
    const dl = document.createElement('a');
    dl.className = 'iconbtn' + (item.blobUrl ? '' : ' hidden');
    dl.href = item.blobUrl || '#';
    dl.download = item.name.replace(/\.[a-z]+$/i, '') + `-cutout.${extFor(state.settings.format)}`;
    dl.textContent = '↓';
    card.appendChild(dl);
    grid.appendChild(card);
  }
}

async function runBatch() {
  if (state.batch.running) return;
  if (state.settings.runMode === 'local' && !localCapable()) {
    return toast(t('rb.err.localUnavailable'), 'err');
  }
  state.batch.running = true;
  renderBatch();
  let ok = 0;
  for (const item of state.batch.items) {
    if (item.blobUrl) continue;
    item.status = t('rb.batch.pending');
    try {
      const { mask } = await inferMask(item.bitmap, (m, p) => {
        item.status = m === 'local' ? `local ${p || 0}%` : t('rb.batch.serverPct');
        renderBatch();
      });
      item.mask = mask;
      const blob = await blobFor(item.bitmap, mask);
      item.blobUrl = URL.createObjectURL(blob);
      item.status = 'done';
      ok++;
    } catch (err) {
      console.error('batch item failed', err);
      item.status = 'error';
      item.err = (err.message || String(err)).slice(0, 40);
    }
    renderBatch();
  }
  state.batch.running = false;
  renderBatch();
  toast(t('rb.batch.done', { ok, total: state.batch.items.length }), ok ? 'ok' : 'err');
}

async function downloadZip() {
  const done = state.batch.items.filter((i) => i.blobUrl);
  if (!done.length) return;
  const entries = [];
  for (let i = 0; i < done.length; i++) {
    const item = done[i];
    const buf = new Uint8Array(await (await fetch(item.blobUrl)).arrayBuffer());
    entries.push({ name: String(i + 1).padStart(2, '0') + '-' + item.name.replace(/\.[a-z]+$/i, '') + `-cutout.${extFor(state.settings.format)}`, data: buf });
  }
  const zip = makeZip(entries);
  const blob = new Blob([zip], { type: 'application/zip' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `background-removed-batch-${entries.length}.zip`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

/* ---------------------------------------------------------- image loading */
async function loadOne(file) {
  const bmp = await createImageBitmap(file);
  if (bmp.width * bmp.height > 40_000_000) throw new Error(t('rb.fileTooBig'));
  installImage(bmp);
}
async function loadFiles(fileList) {
  const files = Array.from(fileList || []).filter((f) => /^image\/(png|jpeg|jpg|webp)$/.test(f.type));
  if (!files.length) return toast(t('rb.notImage'), 'err');
  if (files.length === 1) {
    try {
      await loadOne(files[0]);
    } catch (e) {
      toast(e.message, 'err');
    }
    return;
  }
  // batch mode
  const items = [];
  for (const f of files.slice(0, MAX_BATCH)) {
    try {
      const bmp = await createImageBitmap(f);
      const tc = document.createElement('canvas');
      tc.width = 96;
      tc.height = 96;
      tc.getContext('2d').drawImage(bmp, 0, 0, 96, 96);
      items.push({
        name: f.name,
        bitmap: bmp,
        thumbUrl: tc.toDataURL('image/png'),
        status: t('rb.batch.queued'),
        blobUrl: null,
        mask: null,
      });
    } catch {
      /* skip unreadable file */
    }
  }
  if (files.length > MAX_BATCH) toast(t('rb.batch.max', { n: MAX_BATCH }), 'err');
  state.batch.items = items;
  $('#dropzone').classList.add('hidden');
  renderBatch();
  if (items.length) notifyStatus('rb.batch.loaded', { n: items.length });
}
function installImage(bmp) {
  state.bitmap = bmp;
  state.mask = null;
  state.compositedBlob = null;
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

/* ---------------------------------------------------------- boot */
async function boot() {
  bootChrome();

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

  const registry = await store.getRegistry();
  state.registry = registry;
  state.tool = registry.tools.find((x) => x.id === 'remove-bg');
  if (!store.isToolEnabled('remove-bg')) {
    document.body.innerHTML = `<div class="wrap" style="padding:4rem 20px"><h1>😴</h1><p>${t('tools.disabled')}</p><p><a href="/">← ${t('tool.back')}</a></p></div>`;
    return;
  }
  state.settings = store.effectiveSettings(state.tool);

  document.title = `${pick(state.tool, 'name')} — ${registry.service.name}`;
  $('#toolName').textContent = pick(state.tool, 'name');
  $('#toolDesc').textContent = pick(state.tool, 'description');
  for (const el of document.querySelectorAll('[data-i18n]')) el.textContent = t(el.dataset.i18n);

  const onSettingChange = (key, value) => {
    store.setToolSetting('remove-bg', key, value);
    if (['runMode', 'threads'].includes(key)) return;
    renderOutput().catch(console.error);
    reRenderBatch().catch(console.error);
  };
  const ctrl = renderControls($('#sideControls'), state.tool.settings, state.settings, { onChange: onSettingChange });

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
      reRenderBatch().catch(console.error);
    });
    presetRow.appendChild(b);
  }
  $('#resetBtn').addEventListener('click', () => {
    store.resetTool('remove-bg');
    state.settings = store.effectiveSettings(state.tool);
    $('#sideControls').innerHTML = '';
    renderControls($('#sideControls'), state.tool.settings, state.settings, { onChange: onSettingChange });
    renderOutput().catch(console.error);
    reRenderBatch().catch(console.error);
  });

  // dropzone + paste + file input
  const dz = $('#dropzone');
  const fi = $('#fileInput');
  dz.addEventListener('click', () => fi.click());
  dz.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fi.click(); }
  });
  fi.addEventListener('change', () => loadFiles(fi.files));
  for (const ev of ['dragover', 'dragenter']) dz.addEventListener(ev, (e) => { e.preventDefault(); dz.classList.add('drag'); });
  for (const ev of ['dragleave', 'drop']) dz.addEventListener(ev, (e) => { e.preventDefault(); dz.classList.remove('drag'); });
  dz.addEventListener('drop', (e) => loadFiles(e.dataTransfer.files));
  window.addEventListener('paste', (e) => {
    for (const item of e.clipboardData?.items || []) {
      if (item.type.startsWith('image/')) {
        loadFiles([item.getAsFile()]);
        break;
      }
    }
  });

  // batch controls
  $('#batchRunBtn').addEventListener('click', runBatch);
  $('#zipBtn').addEventListener('click', downloadZip);

  // view tabs
  for (const b of document.querySelectorAll('#viewTabs button')) {
    b.addEventListener('click', () => setView(b.dataset.view));
  }

  // compare slider
  const cmp = $('#viewCompare');
  const handle = $('#compareHandle');
  const move = (clientX) => {
    const r = cmp.getBoundingClientRect();
    if (!r.width) return;
    state.cmpPct = Math.max(0, Math.min(100, ((clientX - r.left) / r.width) * 100));
    applyCmp();
    handle.setAttribute('aria-valuenow', Math.round(state.cmpPct));
  };
  let dragging = false;
  cmp.addEventListener('pointerdown', (e) => { dragging = true; move(e.clientX); });
  window.addEventListener('pointermove', (e) => dragging && move(e.clientX));
  window.addEventListener('pointerup', () => (dragging = false));
  handle.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowLeft') { e.preventDefault(); state.cmpPct = Math.max(0, state.cmpPct - 5); applyCmp(); handle.setAttribute('aria-valuenow', Math.round(state.cmpPct)); }
    if (e.key === 'ArrowRight') { e.preventDefault(); state.cmpPct = Math.min(100, state.cmpPct + 5); applyCmp(); handle.setAttribute('aria-valuenow', Math.round(state.cmpPct)); }
  });
  applyCmp();

  // actions
  $('#runBtn').addEventListener('click', run);
  $('#downloadBtn').addEventListener('click', () => {
    if (!state.outBlob) return;
    const a = document.createElement('a');
    a.href = state.outUrl;
    a.download = `background-removed-${Date.now()}.${extFor(state.settings.format)}`;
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
  store.registerSW();
}

async function reRenderBatch() {
  for (const item of state.batch.items) {
    if (!item.mask) continue;
    const blob = await blobFor(item.bitmap, item.mask);
    if (item.blobUrl) URL.revokeObjectURL(item.blobUrl);
    item.blobUrl = URL.createObjectURL(blob);
  }
  if (state.batch.items.length) renderBatch();
}

boot().catch((e) => {
  console.error(e);
  toast('boot failed: ' + e.message, 'err');
});