/* Tools AI — Image Compressor tool page (100% client-side, no model needed) */
import { t, pick, setLang, getLang, applyI18n } from './i18n.js';
import * as store from './store.js';
import { renderControls } from './controls.js';
import { batch, resetBatch, renderBatchGrid, runBatch, downloadBatchZip, loadBatchFiles, revokeBatchUrls } from './batch.js';
import { $, toast, setStatus, setProgress, formatBytes, downloadBlob, copyBlobToClipboard } from './tool-common.js';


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
  setStatus('cc.loading');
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

  // Auto-compress on load
  compress();
}


/* ---------------------------------------------------------- compress (client-side canvas) */
async function compress() {
  if (!state.bitmap) return;
  if (state.busy) { state.rerunPending = true; return; }
  state.busy = true;
  const runBtn = $('#runBtn');
  const targetBtn = $('#targetBtn');
  if (runBtn) runBtn.disabled = true;
  if (targetBtn) targetBtn.disabled = true;
  setStatus('cc.compressing');
  setProgress(0);

  const t0 = performance.now();
  const bitmap = state.bitmap;
  const originalFile = state.origFile;
  const s = { ...state.settings };
  try {
    setProgress(30);
    const w = bitmap.width;
    const h = bitmap.height;

    let drawW = w, drawH = h;
    if (s.maxDim && s.maxDim !== 'original') {
      const cap = Number(s.maxDim);
      const scale = Math.min(1, cap / Math.max(w, h));
      drawW = Math.max(1, Math.round(w * scale));
      drawH = Math.max(1, Math.round(h * scale));
    }

    const cv = document.createElement('canvas');
    cv.width = drawW;
    cv.height = drawH;
    const ctx = cv.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(bitmap, 0, 0, drawW, drawH);
    setProgress(60);

    const mime = s.format === 'webp' ? 'image/webp' : 'image/jpeg';
    const quality = Math.max(0.1, Math.min(1, (Number(s.quality) || 85) / 100));
    const blob = await new Promise((resolve, reject) => {
      cv.toBlob((result) => result ? resolve(result) : reject(new Error(t('cc.target.error'))), mime, quality);
    });

    if (state.outUrl) URL.revokeObjectURL(state.outUrl);
    state.outBlob = blob;
    state.outUrl = URL.createObjectURL(blob);
    $('#resultImg').src = state.outUrl;
    document.getElementById('resultSize').textContent = formatBytes(blob.size);
    document.getElementById('viewResult').classList.remove('hidden');
    document.getElementById('downloadBtn').classList.remove('hidden');
    const copyBtn = document.getElementById('copyBtn');
    if (copyBtn) copyBtn.classList.remove('hidden');

    const saving = originalFile ? ((originalFile.size - blob.size) / originalFile.size * 100) : 0;
    const before = originalFile ? formatBytes(originalFile.size) : '';
    const after = formatBytes(blob.size);
    const savingLabel = document.getElementById('savingLabel');
    if (savingLabel) savingLabel.textContent =
      `${drawW}×${drawH} • ${before} → ${after} • ${t('cc.saving', { pct: Math.round(saving) })}`;

    setStatus('cc.done');
    setProgress(100);
    toast(t('cc.done'), 'ok');
  } catch (err) {
    console.error(err);
    setStatus('cc.target.error');
    toast(t('cc.target.error') + (err?.message ? ': ' + err.message : ''), 'err');
  } finally {
    state.busy = false;
    if (runBtn) runBtn.disabled = false;
    if (targetBtn) targetBtn.disabled = false;
    if (state.rerunPending) {
      state.rerunPending = false;
      setTimeout(() => compress(), 0);
    }
  }
}

/* ---------------------------------------------------------- batch processing */
async function processBatchItem(item, onProgress) {
  const s = state.settings;
  const w = item.bitmap.width;
  const h = item.bitmap.height;

  let drawW = w, drawH = h;
  if (s.maxDim && s.maxDim !== 'original') {
    const cap = Number(s.maxDim);
    const scale = Math.min(1, cap / Math.max(w, h));
    drawW = Math.max(1, Math.round(w * scale));
    drawH = Math.max(1, Math.round(h * scale));
  }

  const cv = document.createElement('canvas');
  cv.width = drawW;
  cv.height = drawH;
  const ctx = cv.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(item.bitmap, 0, 0, drawW, drawH);

  onProgress(30);

  const mime = s.format === 'webp' ? 'image/webp' : 'image/jpeg';
  const quality = s.format === 'jpeg' ? (s.quality / 100) : undefined;

  return new Promise((resolve) => {
    cv.toBlob((blob) => {
      const blobUrl = URL.createObjectURL(blob);
      const ext = s.format === 'webp' ? 'webp' : 'jpg';
      resolve({
        blobUrl,
        downloadName: item.name.replace(/\.[a-z]+$/i, '') + '-compressed.' + ext,
      });
    }, mime, quality);
  });
}

/* ---------------------------------------------------------- download */
function download() {
  if (!state.outBlob) return;
  const ext = state.settings.format === 'webp' ? 'webp' : 'jpg';
  downloadBlob(state.outBlob, 'compressed-' + Date.now() + '.' + ext);
}

/* ---------------------------------------------------------- settings */
function loadSettings() {
  if (state.controlRefs && state.settings) {
    for (const k of Object.keys(state.settings)) state.controlRefs.setValue(k, state.settings[k]);
  }
}

/* ---------------------------------------------------------- keyboard shortcuts */
window.addEventListener('keydown', (e) => {
  if (e.target.tagName === 'INPUT' && e.target.type === 'text') return;
  if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); compress(); }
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
  const tool = state.registry.tools.find(t => t.id === 'compress');
  state.tool = tool || null;
  document.getElementById('toolName').textContent = (tool ? pick(tool, 'name') : '') || 'Image Compressor';
  document.getElementById('toolDesc').textContent = (tool ? pick(tool, 'description') : '') || '';
  document.title = `${(tool ? pick(tool, 'name') : '') || 'Image Compressor'} — ${t('nav.tools')}`;

  state.settings = {
    quality: 85,
    format: 'jpeg',
    maxDim: 'original',
  };

  state.controlRefs = renderControls($('#sideControls'), state.tool?.settings || [], state.settings, { onChange: (key, val) => {
    state.settings[key] = val;
    if (state.debounceTimer) clearTimeout(state.debounceTimer);
    state.debounceTimer = setTimeout(() => { if (state.bitmap) compress(); }, 400);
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
    if (e.dataTransfer.files[0]) loadFile(e.dataTransfer.files[0]);
  });

  $('#runBtn').addEventListener('click', compress);
  $('#downloadBtn').addEventListener('click', download);
  $('#resetBtn').addEventListener('click', () => {
    state.settings = { quality: 85, format: 'jpeg', maxDim: 'original' };
    loadSettings();
    if (state.bitmap) compress();
  });

  // Quality presets
  const presetRow = document.getElementById('presetRow');
  const presets = [
    { label: 'Smaller (60)', labelBn: 'ছোট (৬০)', quality: 60 },
    { label: 'Balanced (75)', labelBn: 'ভারসাম্য (৭৫)', quality: 75 },
    { label: 'Good (85)', labelBn: 'ভালো (৮৫)', quality: 85 },
    { label: 'High (92)', labelBn: 'উচ্চ (৯২)', quality: 92 },
  ];
  if (presetRow) {
    presets.forEach(p => {
      const btn = document.createElement('button');
      btn.className = 'iconbtn';
      btn.textContent = pick(p, 'label');
      btn.addEventListener('click', () => {
        state.settings.quality = p.quality;
        loadSettings();
        if (state.bitmap) compress();
      });
      presetRow.appendChild(btn);
    });
  }

  // Target size (approx, binary search over quality)
  async function compressToTarget() {
    if (!state.bitmap || state.busy) return;
    const targetKb = Number(document.getElementById('targetKb')?.value || 0);
    const note = document.getElementById('targetNote');
    if (!Number.isFinite(targetKb) || targetKb < 10) {
      if (note) note.textContent = t('cc.target.enter');
      return;
    }

    state.busy = true;
    const runBtn = $('#runBtn');
    const targetBtn = $('#targetBtn');
    if (runBtn) runBtn.disabled = true;
    if (targetBtn) targetBtn.disabled = true;
    setStatus('cc.compressing');
    setProgress(0);
    const bitmap = state.bitmap;
    const originalFile = state.origFile;
    const s = { ...state.settings };

    try {
      const targetBytes = targetKb * 1024;
      const w = bitmap.width;
      const h = bitmap.height;
      let drawW = w, drawH = h;
      if (s.maxDim && s.maxDim !== 'original') {
        const cap = Number(s.maxDim);
        const scale = Math.min(1, cap / Math.max(w, h));
        drawW = Math.max(1, Math.round(w * scale));
        drawH = Math.max(1, Math.round(h * scale));
      }
      const cv = document.createElement('canvas');
      cv.width = drawW;
      cv.height = drawH;
      const ctx = cv.getContext('2d', { willReadFrequently: true });
      ctx.drawImage(bitmap, 0, 0, drawW, drawH);
      setProgress(25);

      const mime = s.format === 'webp' ? 'image/webp' : 'image/jpeg';
      const toBlobQ = (quality) => new Promise((resolve, reject) => {
        cv.toBlob((blob) => blob ? resolve(blob) : reject(new Error(t('cc.target.error'))), mime, quality);
      });
      let best = null;
      let bestQ = 0.1;
      let closestOver = null;
      let closestOverQ = 0.95;
      const highQualityBlob = await toBlobQ(0.95);
      if (highQualityBlob.size <= targetBytes) {
        best = highQualityBlob;
        bestQ = 0.95;
      } else {
        closestOver = highQualityBlob;
        let low = 0.1;
        let high = 0.95;
        const lowQualityBlob = await toBlobQ(low);
        if (lowQualityBlob.size <= targetBytes) {
          best = lowQualityBlob;
          bestQ = low;
        } else {
          closestOver = lowQualityBlob;
          closestOverQ = low;
        }
        for (let i = 0; i < 8 && bestQ < 0.95; i++) {
          const mid = (low + high) / 2;
          const blob = await toBlobQ(mid);
          setProgress(35 + Math.round((i + 1) * 6));
          if (blob.size <= targetBytes) {
            best = blob;
            bestQ = mid;
            low = mid;
          } else {
            if (!closestOver || blob.size < closestOver.size) {
              closestOver = blob;
              closestOverQ = mid;
            }
            high = mid;
          }
        }
        if (!best) {
          best = closestOver;
          bestQ = closestOverQ;
        }
      }
      if (!best) throw new Error(t('cc.target.error'));

      state.settings.quality = Math.round(bestQ * 100);
      loadSettings();
      state.outBlob = best;
      if (state.outUrl) URL.revokeObjectURL(state.outUrl);
      state.outUrl = URL.createObjectURL(best);
      $('#resultImg').src = state.outUrl;
      document.getElementById('resultSize').textContent = formatBytes(best.size);
      document.getElementById('viewResult').classList.remove('hidden');
      document.getElementById('downloadBtn').classList.remove('hidden');
      const copyBtn = document.getElementById('copyBtn');
      if (copyBtn) copyBtn.classList.remove('hidden');
      const saving = originalFile ? ((originalFile.size - best.size) / originalFile.size * 100) : 0;
      const before = originalFile ? formatBytes(originalFile.size) : '';
      const after = formatBytes(best.size);
      const savingLabel = document.getElementById('savingLabel');
      if (savingLabel) savingLabel.textContent =
        `${drawW}×${drawH} • ${before} → ${after} • ${t('cc.saving', { pct: Math.round(saving) })}`;
      setStatus('cc.done');
      setProgress(100);
      if (note) note.textContent = best.size <= targetBytes
        ? t('cc.target.met', { size: after, quality: state.settings.quality })
        : t('cc.target.closest', { size: after, quality: state.settings.quality });
      toast(t('cc.done'), 'ok');
    } catch (err) {
      console.error(err);
      if (note) note.textContent = t('cc.target.error');
      setStatus('cc.target.error');
      throw err;
    } finally {
      state.busy = false;
      if (runBtn) runBtn.disabled = false;
      if (targetBtn) targetBtn.disabled = false;
      if (state.rerunPending) {
        state.rerunPending = false;
        setTimeout(() => compress(), 0);
      }
    }
  }

  const targetBtn = document.getElementById('targetBtn');
  if (targetBtn) targetBtn.addEventListener('click', () => {
    compressToTarget().catch((e) => {
      console.error(e);
      toast(t('cc.target.error') + (e?.message ? ': ' + e.message : ''), 'err');
    });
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
