/* Tools AI — Text Overlay tool page (100% client-side) */
import { t, pick, setLang, getLang, applyI18n } from './i18n.js';
import * as store from './store.js';
import { renderControls } from './controls.js';
import { batch, resetBatch, renderBatchGrid, runBatch, downloadBatchZip, loadBatchFiles, revokeBatchUrls } from './batch.js';
import { $, toast, setStatus, setProgress, formatBytes, downloadBlob, copyBlobToClipboard, canvasToBlob } from './tool-common.js';


const state = {
  registry: null,
  tool: null,
  settings: null,
  bitmap: null,
  origFile: null,
  origUrl: null,
  outBlob: null,
  outUrl: null,
  busy: false,
  rerunPending: false,
  batchMode: false,
};

/* ---------------------------------------------------------- ui helpers */

/* ---------------------------------------------------------- load file */
async function loadFile(file) {
  setProgress(0);
  setStatus('to.loading');
  const bitmap = await createImageBitmap(file);
  state.bitmap = bitmap;
  state.origFile = file;
  state.origUrl = URL.createObjectURL(file);

  $('#originalImg').src = state.origUrl;
  $('#resultImg').src = state.origUrl;
  document.getElementById('origSize').textContent = formatBytes(file.size);
  document.getElementById('resultSize').textContent = formatBytes(file.size);
  document.getElementById('viewOriginal').classList.remove('hidden');
  document.getElementById('workspace').classList.remove('hidden');
  document.getElementById('downloadBtn').classList.add('hidden');
  const _cbh = document.getElementById('copyBtn'); if (_cbh) _cbh.classList.add('hidden');
  setStatus('idle');
  setProgress(100);

  apply();
}


async function loadFiles(fileList) {
  const files = Array.from(fileList || []);
  if (files.length === 1) {
    $('#batchPanel').classList.add('hidden');
    $('#dropzone').classList.remove('hidden');
    await loadFile(files[0]);
    return;
  }
  const items = await loadBatchFiles(files, (item) => {
    renderBatchGrid($('#batchGrid'), { ext: 'png' });
  });
  if (!items.length) return;
  state.batchMode = true;
  $('#dropzone').classList.add('hidden');
  $('#workspace').classList.add('hidden');
  $('#batchPanel').classList.remove('hidden');
  renderBatchGrid($('#batchGrid'), { ext: 'png' });
  setStatus('to.batchLoaded', { n: items.length });
  toast(t('to.batchLoaded', { n: items.length }), 'ok');
}

/* ---------------------------------------------------------- apply text overlay (canvas) */
async function apply() {
  if (!state.bitmap) return;
  if (state.busy) { state.rerunPending = true; return; }
  state.busy = true;
  $('#runBtn').disabled = true;
  setStatus('to.applying');
  setProgress(0);

  const t0 = performance.now();
  try {
    setProgress(30);
    const s = state.settings;
    const w = state.bitmap.width;
    const h = state.bitmap.height;

    const cv = document.createElement('canvas');
    cv.width = w;
    cv.height = h;
    const ctx = cv.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(state.bitmap, 0, 0, w, h);

    setProgress(60);

    // Text settings
    const text = String(s.text || '');
    const fontSize = Math.max(12, Math.round((Number(s.fontSize) || 10) / 100 * Math.min(w, h)));
    const font = s.font || 'sans-serif';
    const color = s.color || '#ffffff';
    const x = (Number(s.x) / 100) * w;
    const y = (Number(s.y) / 100) * h;
    const stroke = (s.stroke === 'true' || s.stroke === true);
    const strokeColor = s.strokeColor || '#000000';
    const strokeWidth = Number(s.strokeWidth) || 3;
    const align = s.align || 'center';
    const alpha = Math.max(0, Math.min(1, Number(s.alpha) || 0));

    if (text) {
      ctx.font = `${fontSize}px ${font}`;
      ctx.textAlign = align;
      ctx.textBaseline = 'middle';
      ctx.globalAlpha = alpha;
      const lines = text.split(/\n/);
      const lineHeight = Math.round(fontSize * 1.25);
      const startY = y - ((lines.length - 1) * lineHeight) / 2;
      for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        const ly = startY + i * lineHeight;
        if (stroke) {
          ctx.strokeStyle = strokeColor;
          ctx.lineWidth = strokeWidth;
          ctx.lineJoin = 'round';
          ctx.strokeText(line, x, ly);
        }
        ctx.fillStyle = color;
        ctx.fillText(line, x, ly);
      }
      ctx.globalAlpha = 1;
    }

    setProgress(90);

    const mime = s.format === 'webp' ? 'image/webp' : (s.format === 'jpeg' ? 'image/jpeg' : 'image/png');
    const quality = s.format === 'jpeg' ? (s.quality / 100) : undefined;

    const blob = await canvasToBlob(cv, mime, quality);
    if (state.outUrl) URL.revokeObjectURL(state.outUrl);
    state.outBlob = blob;
    state.outUrl = URL.createObjectURL(blob);
    $('#resultImg').src = state.outUrl;
    document.getElementById('resultSize').textContent = formatBytes(blob.size);
    document.getElementById('viewResult').classList.remove('hidden');
    document.getElementById('downloadBtn').classList.remove('hidden');
    const _cb = document.getElementById('copyBtn'); if (_cb) _cb.classList.remove('hidden');

    const saving = ((state.origFile.size - blob.size) / state.origFile.size * 100);
    const _sl=document.getElementById('savingLabel'); if(_sl) _sl.textContent =
      t('to.saving', { pct: Math.round(saving) });

    const ms = Math.round(performance.now() - t0);
    setStatus('to.done', { ms });
    setProgress(100);
    toast(t('to.done'), 'ok');

  } catch (err) {
    console.error(err);
    setStatus('error');
    toast(err.message || 'Apply failed', 'err');
  } finally {
    state.busy = false;
    $('#runBtn').disabled = false;
    if (state.rerunPending) {
      state.rerunPending = false;
      setTimeout(() => apply(), 0);
    }
  }
}

/* ---------------------------------------------------------- download */
function download() {
  if (!state.outBlob) return;
  const ext = state.settings.format === 'webp' ? 'webp' : (state.settings.format === 'jpeg' ? 'jpg' : 'png');
  downloadBlob(state.outBlob, 'text-overlay-' + Date.now() + '.' + ext);
}

/* ---------------------------------------------------------- settings */
function loadSettings() {
  if (state.controlRefs && state.settings) {
    for (const k of Object.keys(state.settings)) {
      try { state.controlRefs.setValue(k, state.settings[k]); } catch {}
    }
  }
}

/* ---------------------------------------------------------- keyboard shortcuts */
window.addEventListener('keydown', (e) => {
  if (e.target.tagName === 'INPUT' && e.target.type === 'text') return;
  if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); apply(); }
  if ((e.ctrlKey || e.metaKey) && e.key === 's') { e.preventDefault(); $('#downloadBtn').click(); }
});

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
  const tool = state.registry.tools.find(t => t.id === 'text-overlay');
  state.tool = tool || null;
  document.getElementById('toolName').textContent = (tool ? pick(tool, 'name') : '') || 'Text Overlay';
  document.getElementById('toolDesc').textContent = (tool ? pick(tool, 'description') : '') || '';
  document.title = `${(tool ? pick(tool, 'name') : '') || 'Text Overlay'} — ${t('nav.tools')}`;

  state.settings = {
    text: 'Hello',
    fontSize: 10,
    font: 'sans-serif',
    color: '#ffffff',
    x: 50,
    y: 50,
    stroke: 'true',
    strokeColor: '#000000',
    strokeWidth: 3,
    align: 'center',
    alpha: 1,
    format: 'png',
    quality: 92,
  };

  state.controlRefs = renderControls($('#sideControls'), state.tool?.settings || [], state.settings, { onChange: (key, val) => {
    state.settings[key] = val;
    if (state.debounceTimer) clearTimeout(state.debounceTimer);
    state.debounceTimer = setTimeout(() => { if (state.bitmap) apply(); }, 400);
  }, });

  $('#fileInput').addEventListener('change', (e) => {
    if (e.target.files.length) loadFiles(e.target.files);
  });

  const dz = $('#dropzone');
  dz.addEventListener('click', () => $('#fileInput').click());
  dz.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); $('#fileInput').click(); } });
  dz.addEventListener('dragover', (e) => { e.preventDefault(); dz.classList.add('drag'); });
  dz.addEventListener('dragleave', () => dz.classList.remove('drag'));
  dz.addEventListener('drop', (e) => {
    e.preventDefault();
    dz.classList.remove('drag');
    if (e.dataTransfer.files[0]) loadFiles(e.dataTransfer.files);
  });

  $('#runBtn').addEventListener('click', apply);
  $('#downloadBtn').addEventListener('click', download);
  $('#resetBtn').addEventListener('click', () => {
    state.settings = {
      text: 'Hello', fontSize: 10, font: 'sans-serif', color: '#ffffff',
      x: 50, y: 50, stroke: 'true', strokeColor: '#000000', strokeWidth: 3,
      align: 'center', alpha: 1, format: 'png', quality: 92,
    };
    loadSettings();
    if (state.bitmap) apply();
  });

  // Drag on result preview to reposition text
  const resultBox = document.getElementById('viewResult');
  const resultImg = document.getElementById('resultImg');
  let draggingText = false;
  let dragApplyPending = false;
  function scheduleDragApply() {
    if (dragApplyPending) return;
    dragApplyPending = true;
    requestAnimationFrame(() => {
      dragApplyPending = false;
      if (state.bitmap) apply();
    });
  }
  function setTextPosFromEvent(e, immediate) {
    if (!resultImg) return;
    const rect = resultImg.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const x = Math.max(0, Math.min(100, ((e.clientX - rect.left) / rect.width) * 100));
    const y = Math.max(0, Math.min(100, ((e.clientY - rect.top) / rect.height) * 100));
    state.settings.x = Math.round(x);
    state.settings.y = Math.round(y);
    if (state.controlRefs) {
      try { state.controlRefs.setValue('x', state.settings.x); } catch {}
      try { state.controlRefs.setValue('y', state.settings.y); } catch {}
    }
    if (immediate) { if (state.bitmap) apply(); }
    else scheduleDragApply();
  }
  if (resultBox) {
    resultBox.style.cursor = 'crosshair';
    resultBox.style.touchAction = 'none';
    resultBox.addEventListener('pointerdown', (e) => {
      if (!state.bitmap) return;
      e.preventDefault();
      draggingText = true;
      resultBox.setPointerCapture?.(e.pointerId);
      setTextPosFromEvent(e, true);
    });
    resultBox.addEventListener('pointermove', (e) => {
      if (!draggingText) return;
      e.preventDefault();
      setTextPosFromEvent(e, false);
    });
    const endDrag = () => { draggingText = false; };
    resultBox.addEventListener('pointerup', endDrag);
    resultBox.addEventListener('pointercancel', endDrag);
  }

  const presetRow = document.getElementById('presetRow');
  const presets = [
    { label: 'Center', labelBn: 'কেন্দ্র', values: { x: 50, y: 50, fontSize: 10, align: 'center', alpha: 1, stroke: 'true' } },
    { label: 'Watermark', labelBn: 'ওয়াটারমার্ক', values: { x: 50, y: 88, fontSize: 4, align: 'center', alpha: 0.35, stroke: 'false' } },
    { label: 'Top caption', labelBn: 'উপরের ক্যাপশন', values: { x: 50, y: 10, fontSize: 9, align: 'center', alpha: 1, stroke: 'true', strokeWidth: 4 } },
    { label: 'Bottom caption', labelBn: 'নিচের ক্যাপশন', values: { x: 50, y: 90, fontSize: 9, align: 'center', alpha: 1, stroke: 'true', strokeWidth: 4 } },
  ];
  if (presetRow) {
    presets.forEach(p => {
      const btn = document.createElement('button');
      btn.className = 'iconbtn';
      btn.textContent = pick(p, 'label');
      btn.addEventListener('click', () => {
        Object.assign(state.settings, p.values);
        loadSettings();
        if (state.bitmap) apply();
      });
      presetRow.appendChild(btn);
    });
  }

  // Batch controls
  $('#batchRunBtn').addEventListener('click', async () => {
    batch.mode = 'text-overlay';
    batch.processFn = processBatchItem;
    const ext = state.settings.format === 'webp' ? 'webp' : (state.settings.format === 'jpeg' ? 'jpg' : 'png');
    batch.onProgress = (item, pct) => {
      renderBatchGrid($('#batchGrid'), { ext });
      document.getElementById('batchProgress').textContent = item.name + ': ' + Math.round(pct) + '%';
    };
    batch.onComplete = (ok, total) => {
      document.getElementById('batchProgress').textContent = t('to.batchDone', { ok, total });
      $('#batchZipBtn').classList.remove('hidden');
      renderBatchGrid($('#batchGrid'), { ext });
    };
    await runBatch();
  });

  $('#batchZipBtn').addEventListener('click', () => {
    downloadBatchZip('text-overlay-batch.zip');
  });
}

async function processBatchItem(item, onProgress) {
  const s = state.settings;
  const w = item.bitmap.width;
  const h = item.bitmap.height;

  const cv = document.createElement('canvas');
  cv.width = w;
  cv.height = h;
  const ctx = cv.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(item.bitmap, 0, 0, w, h);

  onProgress(30);

  const text = String(s.text || '');
  const fontSize = Math.max(12, Math.round((Number(s.fontSize) || 10) / 100 * Math.min(w, h)));
  const font = s.font || 'sans-serif';
  const color = s.color || '#ffffff';
  const x = (Number(s.x) / 100) * w;
  const y = (Number(s.y) / 100) * h;
  const stroke = (s.stroke === 'true' || s.stroke === true);
  const strokeColor = s.strokeColor || '#000000';
  const strokeWidth = Number(s.strokeWidth) || 3;
  const align = s.align || 'center';
  const alpha = Math.max(0, Math.min(1, Number(s.alpha) || 0));

  if (text) {
    ctx.font = `${fontSize}px ${font}`;
    ctx.textAlign = align;
    ctx.textBaseline = 'middle';
    ctx.globalAlpha = alpha;
    const lines = text.split(/\n/);
    const lineHeight = Math.round(fontSize * 1.25);
    const startY = y - ((lines.length - 1) * lineHeight) / 2;
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const ly = startY + i * lineHeight;
      if (stroke) {
        ctx.strokeStyle = strokeColor;
        ctx.lineWidth = strokeWidth;
        ctx.lineJoin = 'round';
        ctx.strokeText(line, x, ly);
      }
      ctx.fillStyle = color;
      ctx.fillText(line, x, ly);
    }
    ctx.globalAlpha = 1;
  }

  onProgress(90);

  const mime = s.format === 'webp' ? 'image/webp' : (s.format === 'jpeg' ? 'image/jpeg' : 'image/png');
  const quality = (s.format === 'jpeg' || s.format === 'webp') ? ((Number(s.quality) || 92) / 100) : undefined;
  const ext = s.format === 'webp' ? 'webp' : (s.format === 'jpeg' ? 'jpg' : 'png');

  return new Promise((resolve) => {
    cv.toBlob((blob) => {
      const blobUrl = URL.createObjectURL(blob);
      resolve({
        blobUrl,
        downloadName: item.name.replace(/\.[a-z]+$/i, '') + '-text.' + ext,
      });
    }, mime, quality);
  });
}



  const copyBtn = $('#copyBtn');
  if (copyBtn) copyBtn.addEventListener('click', () => {
    if (state.outBlob) copyBlobToClipboard(state.outBlob);
  });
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
