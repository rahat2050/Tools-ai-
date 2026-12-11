/* Tools AI — Border / Frame tool page (100% client-side) */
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
  setStatus('bd.loading');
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
  setStatus('bd.batchLoaded', { n: items.length });
  toast(t('bd.batchLoaded', { n: items.length }), 'ok');
}

function roundRectPath(ctx, x, y, w, h, r) {
  const rr = Math.max(0, Math.min(Number(r) || 0, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

/* ---------------------------------------------------------- apply border (canvas) */
async function apply() {
  if (!state.bitmap) return;
  if (state.busy) { state.rerunPending = true; return; }
  state.busy = true;
  $('#runBtn').disabled = true;
  setStatus('bd.applying');
  setProgress(0);

  const t0 = performance.now();
  try {
    setProgress(30);
    const s = state.settings;
    const w = state.bitmap.width;
    const h = state.bitmap.height;

    const borderW = s.borderWidth || 0;
    const borderColor = s.borderColor || '#ffffff';
    const rounded = s.rounded === 'true';
    const radius = s.radius || 0;
    const inner = s.inner === 'true';
    const innerColor = s.innerColor || '#000000';
    const innerWidth = s.innerWidth || 0;

    const outW = w + borderW * 2;
    const outH = h + borderW * 2;

    const cv = document.createElement('canvas');
    cv.width = outW;
    cv.height = outH;
    const ctx = cv.getContext('2d', { willReadFrequently: true });

    if (rounded && radius > 0) {
      roundRectPath(ctx, 0, 0, outW, outH, radius);
      ctx.save();
      ctx.clip();
    }

    // Draw border background
    ctx.fillStyle = borderColor;
    ctx.fillRect(0, 0, outW, outH);

    // Draw inner border if enabled
    if (inner && innerWidth > 0) {
      ctx.fillStyle = innerColor;
      ctx.fillRect(innerWidth, innerWidth, outW - innerWidth * 2, outH - innerWidth * 2);
    }

    // Draw image
    ctx.drawImage(state.bitmap, borderW + (inner ? innerWidth : 0), borderW + (inner ? innerWidth : 0));

    if (rounded && radius > 0) {
      ctx.restore();
    }

    setProgress(70);

    // Encode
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
      t('bd.saving', { pct: Math.round(saving) });

    const ms = Math.round(performance.now() - t0);
    setStatus('bd.done', { ms });
    setProgress(100);
    toast(t('bd.done'), 'ok');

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
  downloadBlob(state.outBlob, 'bordered-' + Date.now() + '.' + ext);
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
  const tool = state.registry.tools.find(t => t.id === 'border');
  state.tool = tool || null;
  document.getElementById('toolName').textContent = (tool ? pick(tool, 'name') : '') || 'Border / Frame';
  document.getElementById('toolDesc').textContent = (tool ? pick(tool, 'description') : '') || '';
  document.title = `${(tool ? pick(tool, 'name') : '') || 'Border / Frame'} — ${t('nav.tools')}`;

  state.settings = {
    borderWidth: 20,
    borderColor: '#ffffff',
    rounded: 'false',
    radius: 0,
    inner: 'false',
    innerColor: '#000000',
    innerWidth: 0,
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
      borderWidth: 20, borderColor: '#ffffff', rounded: 'false', radius: 0,
      inner: 'false', innerColor: '#000000', innerWidth: 0, format: 'png', quality: 92,
    };
    loadSettings();
    if (state.bitmap) apply();
  });

  const presetRow = document.getElementById('presetRow');
  const presets = [
    { label: 'White', labelBn: 'সাদা', values: { borderWidth: 24, borderColor: '#ffffff', rounded: 'false', radius: 0, inner: 'false', innerWidth: 0 } },
    { label: 'Black', labelBn: 'কালো', values: { borderWidth: 20, borderColor: '#111111', rounded: 'false', radius: 0, inner: 'false', innerWidth: 0 } },
    { label: 'Polaroid', labelBn: 'পোলারয়েড', values: { borderWidth: 36, borderColor: '#f8f8f5', rounded: 'false', radius: 0, inner: 'true', innerColor: '#e5e5e5', innerWidth: 2 } },
    { label: 'Rounded', labelBn: 'গোলাকার', values: { borderWidth: 18, borderColor: '#ffffff', rounded: 'true', radius: 28, inner: 'false', innerWidth: 0 } },
    { label: 'None', labelBn: 'কোনোটিই নয়', values: { borderWidth: 0, rounded: 'false', radius: 0, inner: 'false', innerWidth: 0 } },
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
    batch.mode = 'border';
    batch.processFn = processBatchItem;
    const ext = state.settings.format === 'webp' ? 'webp' : (state.settings.format === 'jpeg' ? 'jpg' : 'png');
    batch.onProgress = (item, pct) => {
      renderBatchGrid($('#batchGrid'), { ext });
      document.getElementById('batchProgress').textContent = item.name + ': ' + Math.round(pct) + '%';
    };
    batch.onComplete = (ok, total) => {
      document.getElementById('batchProgress').textContent = t('bd.batchDone', { ok, total });
      $('#batchZipBtn').classList.remove('hidden');
      renderBatchGrid($('#batchGrid'), { ext });
    };
    await runBatch();
  });

  $('#batchZipBtn').addEventListener('click', () => {
    downloadBatchZip('border-batch.zip');
  });
}

async function processBatchItem(item, onProgress) {
  const s = state.settings;
  const w = item.bitmap.width;
  const h = item.bitmap.height;

  const borderW = Number(s.borderWidth) || 0;
  const borderColor = s.borderColor || '#ffffff';
  const rounded = s.rounded === 'true';
  const radius = Number(s.radius) || 0;
  const inner = s.inner === 'true';
  const innerColor = s.innerColor || '#000000';
  const innerWidth = Number(s.innerWidth) || 0;

  const outW = w + borderW * 2;
  const outH = h + borderW * 2;

  const cv = document.createElement('canvas');
  cv.width = outW;
  cv.height = outH;
  const ctx = cv.getContext('2d', { willReadFrequently: true });

  if (rounded && radius > 0) {
    roundRectPath(ctx, 0, 0, outW, outH, radius);
    ctx.save();
    ctx.clip();
  }

  ctx.fillStyle = borderColor;
  ctx.fillRect(0, 0, outW, outH);

  if (inner && innerWidth > 0) {
    ctx.fillStyle = innerColor;
    ctx.fillRect(innerWidth, innerWidth, outW - innerWidth * 2, outH - innerWidth * 2);
  }

  ctx.drawImage(item.bitmap, borderW + (inner ? innerWidth : 0), borderW + (inner ? innerWidth : 0));
  if (rounded && radius > 0) ctx.restore();

  onProgress(90);

  const mime = s.format === 'webp' ? 'image/webp' : (s.format === 'jpeg' ? 'image/jpeg' : 'image/png');
  const quality = (s.format === 'jpeg' || s.format === 'webp') ? ((Number(s.quality) || 92) / 100) : undefined;
  const ext = s.format === 'webp' ? 'webp' : (s.format === 'jpeg' ? 'jpg' : 'png');

  return new Promise((resolve) => {
    cv.toBlob((blob) => {
      const blobUrl = URL.createObjectURL(blob);
      resolve({
        blobUrl,
        downloadName: item.name.replace(/\.[a-z]+$/i, '') + '-bordered.' + ext,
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
