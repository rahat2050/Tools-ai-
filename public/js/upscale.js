/* Tools AI — Image Upscaler tool page */
import { t, pick, setLang, getLang, applyI18n } from './i18n.js';
import * as store from './store.js';
import { $, toast, setProgress, setStatusText as setStatus, downloadBlob, copyBlobToClipboard } from './tool-common.js';

const state = {
  registry: null,
  tool: null,
  settings: { maxIn: '512' },
  originalBlob: null,
  resultBlob: null,
  busy: false,
};

function showImage(imgEl, blob) {
  const url = URL.createObjectURL(blob);
  imgEl.onload = () => { /* keep url */ };
  imgEl.src = url;
  imgEl.classList.remove('hidden');
  return url;
}

function loadSettingsFromUI() {
  if (!state.tool) return;
  for (const s of state.tool.settings || []) {
    const el = document.getElementById('setting-' + s.key);
    if (el) state.settings[s.key] = el.value;
  }
}

function renderSettings() {
  const side = $('#sideControls');
  side.innerHTML = '';
  const defs = (state.tool && state.tool.settings) || [];
  for (const s of defs) {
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
      input.value = state.settings[s.key] ?? s.default;
    } else {
      input = document.createElement('input');
      input.type = 'text';
      input.className = 'sel';
      input.value = state.settings[s.key] ?? s.default;
    }
    input.id = 'setting-' + s.key;
    input.addEventListener('change', () => { state.settings[s.key] = input.value; });
    wrap.appendChild(input);
    side.appendChild(wrap);
  }
}

async function loadFile(file) {
  if (!file) return;
  state.originalBlob = file;
  showImage($('#originalImg'), file);
  $('#workspace').classList.remove('hidden');
  $('#viewTabs').classList.remove('hidden');
  $('#downloadBtn').classList.add('hidden');
  $('#resultImg').classList.add('hidden');
  $('#viewResult').classList.add('hidden');
  $('#viewCompare').classList.add('hidden');
  $('#viewOriginal').classList.remove('hidden');
  state.view = 'original';
  updateViewTabs();
  setStatus(t('rb.status.idle'));
  setProgress(0);
}

function updateViewTabs() {
  for (const btn of $('#viewTabs').querySelectorAll('button')) {
    btn.classList.toggle('active', btn.dataset.view === state.view);
  }
}

function showView(name) {
  state.view = name;
  $('#viewOriginal').classList.toggle('hidden', name !== 'original');
  $('#viewResult').classList.toggle('hidden', name !== 'result');
  $('#viewCompare').classList.toggle('hidden', name !== 'compare');
  updateViewTabs();
}

async function runUpscale() {
  if (!state.originalBlob || state.busy) return;
  loadSettingsFromUI();
  state.busy = true;
  $('#runBtn').disabled = true;
  $('#downloadBtn').classList.add('hidden');
  setStatus(t('us.run') + '…');
  setProgress(10);
  try {
    const form = new FormData();
    form.append('file', state.originalBlob);
    // server accepts image/png or JSON {url}; always send a PNG blob
    const maxIn = Number(state.settings.maxIn) || 512;
    let uploadBlob = state.originalBlob;
    try {
      const bmp = await createImageBitmap(state.originalBlob);
      const scale = Math.min(1, maxIn / Math.max(bmp.width, bmp.height));
      const w = Math.max(1, Math.round(bmp.width * (scale < 1 ? scale : 1)));
      const h = Math.max(1, Math.round(bmp.height * (scale < 1 ? scale : 1)));
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      const ctx = c.getContext('2d');
      ctx.drawImage(bmp, 0, 0, w, h);
      bmp.close();
      uploadBlob = await new Promise((resolve) => c.toBlob(resolve, 'image/png'));
    } catch {
      // fall back to original blob
    }
    const r = await fetch('/api/infer/upscale', {
      method: 'POST',
      headers: { 'Content-Type': 'image/png' },
      body: uploadBlob,
    });
    if (!r.ok) {
      const err = await r.json().catch(() => ({}));
      throw new Error(err.error || `HTTP ${r.status}`);
    }
    state.resultBlob = await r.blob();
    setProgress(100);
    showImage($('#resultImg'), state.resultBlob);
    $('#viewResult').classList.remove('hidden');
    $('#downloadBtn').classList.remove('hidden');
    const cb=$('#copyBtn'); if(cb) cb.classList.remove('hidden');
    // prepare compare
    $('#compareOrig').src = $('#originalImg').src;
    $('#compareUp').src = $('#resultImg').src;
    $('#compareTop').style.width = '50%';
    $('#compareHandle').style.left = '50%';
    showView('result');
    setStatus('Done');
    if (store.getTelemetryEnabled && store.getTelemetryEnabled()) {
      try { store.recordTelemetry && store.recordTelemetry('upscaleRequests'); } catch {}
    }
  } catch (e) {
    console.error(e);
    setStatus('Error: ' + e.message);
    toast(e.message, 'err');
  } finally {
    state.busy = false;
    $('#runBtn').disabled = false;
  }
}

function downloadResult() {
  if (!state.resultBlob) return;
  downloadBlob(state.resultBlob, 'upscaled-4x.png');
}

function initCompare() {
  const box = $('#viewCompare');
  const handle = $('#compareHandle');
  const top = $('#compareTop');
  let dragging = false;
  const setPct = (clientX) => {
    const rect = box.getBoundingClientRect();
    let x = clientX - rect.left;
    x = Math.max(0, Math.min(rect.width, x));
    const pct = (x / rect.width) * 100;
    handle.style.left = pct + '%';
    top.style.width = pct + '%';
  };
  handle.addEventListener('mousedown', (e) => { dragging = true; e.preventDefault(); });
  window.addEventListener('mouseup', () => { dragging = false; });
  window.addEventListener('mousemove', (e) => { if (dragging) setPct(e.clientX); });
  handle.addEventListener('touchstart', () => { dragging = true; }, { passive: true });
  window.addEventListener('touchend', () => { dragging = false; });
  window.addEventListener('touchmove', (e) => { if (dragging && e.touches[0]) setPct(e.touches[0].clientX); }, { passive: true });
}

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
    state.registry = await store.getRegistry();
    state.tool = state.registry.tools.find((t0) => t0.id === 'upscale') || null;
  } catch (e) {
    console.error('tool registry load failed', e);
  }

  if (state.tool) {
    document.getElementById('toolName').textContent = pick(state.tool, 'name');
    document.getElementById('toolDesc').textContent = pick(state.tool, 'description');
    document.title = `${pick(state.tool, 'name')} — ${t('nav.tools')}`;
    for (const s of state.tool.settings || []) state.settings[s.key] = s.default;
  }
  renderSettings();

  // wire UI
  const dropzone = $('#dropzone');
  const fileInput = $('#fileInput');
  dropzone.addEventListener('click', () => fileInput.click());
  dropzone.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fileInput.click(); } });
  fileInput.addEventListener('change', (e) => { if (e.target.files[0]) loadFile(e.target.files[0]); });
  dropzone.addEventListener('dragover', (e) => { e.preventDefault(); dropzone.style.borderColor = 'var(--accent)'; });
  dropzone.addEventListener('dragleave', () => { dropzone.style.borderColor = ''; });
  dropzone.addEventListener('drop', (e) => { e.preventDefault(); dropzone.style.borderColor = ''; if (e.dataTransfer.files[0]) loadFile(e.dataTransfer.files[0]); });

  $('#runBtn').addEventListener('click', runUpscale);
  $('#downloadBtn').addEventListener('click', downloadResult);
  const copyBtn = $('#copyBtn');
  if (copyBtn) copyBtn.addEventListener('click', () => {
    if (state.resultBlob) copyBlobToClipboard(state.resultBlob);
  });
  $('#resetBtn').addEventListener('click', () => {
    if (state.tool) for (const s of state.tool.settings || []) state.settings[s.key] = s.default;
    renderSettings();
  });

  $('#viewTabs').addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-view]');
    if (btn) showView(btn.dataset.view);
  });

  document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); runUpscale(); }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { if (state.resultBlob) { e.preventDefault(); downloadResult(); } }
  });

  initCompare();
  setStatus(t('rb.status.idle'));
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
