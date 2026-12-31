/* Tools AI — Shared batch processing module for client-side tools */
import { makeZip } from './zip.js';
import { t } from './i18n.js';

import { decodeImage } from './image-input.js';
import { startRocketProgress, setRocketProgress, finishRocketProgress, cancelRocketProgress } from './rocket-progress.js';
const MAX_BATCH = 12;
let loadGeneration = 0;
const batchDocuments = new WeakMap();

export const batch = {
  items: [],
  running: false,
  mode: null, // 'compress' | 'grayscale' | 'rotate' | 'resize' | 'crop' | 'adjust' | 'filter'
  processFn: null, // async (item, onProgress) => { blobUrl: string }
  onProgress: null,
  onComplete: null,
};

export function resetBatch() {
  if (batch.running) return;
  cancelRocketProgress();
  loadGeneration++;
  revokeBatchUrls();
  for (const item of batch.items) item.bitmap?.close?.();
  batch.items = [];
  batch.running = false;
  batch.mode = null;
  batch.processFn = null;
  batch.onProgress = null;
  batch.onComplete = null;
}

// Settings apply to an entire batch. Once changed, old encoded outputs no
// longer represent the visible controls and must not be offered as current.
function watchBatchSettings(container, opts) {
  const doc = container.ownerDocument;
  const existing = batchDocuments.get(doc);
  if (existing) { existing.container = container; existing.opts = opts; return; }
  const context = { container, opts };
  batchDocuments.set(doc, context);
  const invalidate = event => {
    const target = event.target;
    if (!target?.closest?.('aside.side') || batch.running) return;
    if (event.type === 'click' && !target.closest('#resetBtn, #presetRow button')) return;
    if (event.type !== 'click' && !target.matches('input, select, textarea')) return;
    if (!batch.items.some(item => item.blobUrl)) return;
    for (const item of batch.items) {
      if (!item.blobUrl) continue;
      URL.revokeObjectURL(item.blobUrl);
      item.blobUrl = item.downloadName = null;
      item.warning = null;
      item.status = 'queued';
    }
    doc.getElementById('batchZipBtn')?.classList.add('hidden');
    const progress = doc.getElementById('batchProgress');
    if (progress) { progress.setAttribute('aria-live', 'polite'); progress.textContent = t('batch.settingsChanged'); }
    renderBatchGrid(context.container, context.opts);
  };
  for (const type of ['input', 'change', 'click']) doc.addEventListener(type, invalidate, true);
}

/** Render batch grid into a container element. */
export function renderBatchGrid(container, opts = {}) {
  watchBatchSettings(container, opts);
  const {
    showStatus = true,
    showDownload = true,
    showRemove = true,
    itemName = (i) => i.name,
    ext = 'png',
  } = opts;
  container.innerHTML = '';

  if (!batch.items.length) {
    const empty = document.createElement('div');
    empty.className = 'foot'; empty.style.cssText = 'color:var(--muted);font-size:12.5px';
    empty.textContent = t('batch.empty'); container.appendChild(empty);
    return;
  }

  const grid = document.createElement('div');
  grid.className = 'batchgrid';

  for (const item of batch.items) {
    const card = document.createElement('div');
    card.className = 'batch-item' + (item.status === 'done' ? ' done' : item.status === 'error' ? ' error' : '');

    const thumb = document.createElement('img');
    thumb.className = 'batch-thumb';
    if (item.thumbUrl) thumb.src = item.thumbUrl;
    thumb.alt = item.name;
    card.appendChild(thumb);

    const meta = document.createElement('div');
    meta.className = 'batch-meta';

    const nm = document.createElement('div');
    nm.className = 'batch-name';
    nm.textContent = itemName(item);
    meta.appendChild(nm);

    if (showStatus) {
      const st = document.createElement('div');
      st.className = 'batch-status';
      const statuses = { queued:t('batch.status.queued'), processing:t('batch.status.processing'), done:t('batch.status.done'), error:t('batch.status.error') };
      const statusText = statuses[item.status] || item.status || '';
      st.textContent = item.status === 'error' && item.err ? `${statusText}: ${item.err}` : statusText;
      st.style.color = item.status === 'done' ? 'var(--ok-fg)' : item.status === 'error' ? 'var(--err-fg)' : 'var(--muted)';
      meta.appendChild(st);
    }
    if (item.warning) {
      const warning = document.createElement('div');
      warning.className = 'batch-warning';
      warning.textContent = item.warning;
      warning.setAttribute('role', 'status');
      meta.appendChild(warning);
    }
    card.appendChild(meta);

    if (showDownload && item.blobUrl && !batch.running) {
      const dl = document.createElement('a');
      dl.className = 'iconbtn';
      dl.href = item.blobUrl;
      dl.download = item.downloadName || (item.name.replace(/\.[a-z]+$/i, '') + `-processed.${ext}`);
      dl.textContent = '↓';
      dl.setAttribute('aria-label', t('batch.downloadItem', { name: itemName(item) }));
      card.appendChild(dl);
    }

    if (showRemove) {
      const rm = document.createElement('button');
      rm.className = 'iconbtn danger';
      rm.textContent = '✕';
      rm.setAttribute('aria-label', t('batch.removeItem', { name: itemName(item) }));
      rm.disabled = batch.running;
      rm.addEventListener('click', () => {
        if (batch.running) return;
        item.bitmap?.close?.();
        if (item.thumbUrl?.startsWith('blob:')) URL.revokeObjectURL(item.thumbUrl);
        if (item.blobUrl) URL.revokeObjectURL(item.blobUrl);
        batch.items = batch.items.filter((it) => it !== item);
        renderBatchGrid(container, opts);
        if (batch.onComplete) batch.onComplete(batch.items.filter(i => i.status === 'done').length, batch.items.length);
      });
      card.appendChild(rm);
    }

    grid.appendChild(card);
  }
  container.appendChild(grid);
}

/** Run batch processing for all pending items. */
export async function runBatch() {
  if (batch.running || !batch.processFn || !batch.items.length) return;
  batch.running = true;
  const total = batch.items.length;
  let completed = 0;
  const controls = [...document.querySelectorAll('aside.side input, aside.side select, aside.side textarea, aside.side button, #batchRunBtn, #batchZipBtn')];
  const disabledStates = controls.map(el => el.disabled);
  const sidebar = document.querySelector('aside.side');
  const priorTabIndex = sidebar?.getAttribute('tabindex');
  sidebar?.setAttribute('tabindex', '0'); // remains keyboard-scrollable when controls are disabled
  controls.forEach(el => { el.disabled = true; });
  startRocketProgress();
  setRocketProgress(0);
  try {
    for (let index = 0; index < total; index++) {
      const item = batch.items[index];
      setRocketProgress((index / total) * 100);
      if (!item) {
        completed++;
        setRocketProgress((completed / total) * 100);
        continue;
      }
      if (!item.file && !item.bitmap) {
        item.status = 'error';
        if (batch.onProgress) batch.onProgress(item, 100);
        completed++;
        setRocketProgress((completed / total) * 100);
        continue;
      }
      if (item.blobUrl) URL.revokeObjectURL(item.blobUrl);
      item.blobUrl = null;
      item.downloadName = null;
      item.err = null;
      item.warning = null;
      item.status = 'processing';
      if (batch.onProgress) batch.onProgress(item, 0);
      try {
        // Decode only the current file; holding all full-size bitmaps can exhaust memory.
        if (item.file) item.bitmap = await decodeImage(item.file);
        const result = await batch.processFn(item, (p) => {
          const itemPct = Math.max(0, Math.min(100, Number(p) || 0));
          setRocketProgress(((index + itemPct / 100) / total) * 100);
          if (batch.onProgress) batch.onProgress(item, p);
        });
        if (result.blobUrl) {
          item.blobUrl = result.blobUrl;
          item.downloadName = result.downloadName || item.downloadName;
          item.warning = result.warning || null;
          item.status = 'done';
        } else {
          item.status = 'error';
          item.err = result.error || 'Unknown error';
        }
      } catch (err) {
        console.error('batch item failed', err);
        item.status = 'error';
        item.err = (err.message || String(err)).slice(0, 40);
      } finally {
        if (item.file) { item.bitmap?.close?.(); item.bitmap = null; }
      }
      completed++;
      setRocketProgress((completed / total) * 100);
      if (batch.onProgress) batch.onProgress(item, 100);
    }
  } finally {
    batch.running = false;
    controls.forEach((el, index) => { el.disabled = disabledStates[index]; });
    if (sidebar) { if (priorTabIndex === null) sidebar.removeAttribute('tabindex'); else sidebar.setAttribute('tabindex', priorTabIndex); }
    const done = batch.items.filter(i => i.status === 'done').length;
    if (done === total) finishRocketProgress();
    else cancelRocketProgress();
    if (batch.onComplete) batch.onComplete(done, total);
  }
}

/** Download all completed items as a ZIP. */
export async function downloadBatchZip(zipName = 'batch.zip') {
  const done = batch.items.filter((i) => i.blobUrl);
  if (batch.running || !done.length) return;

  const entries = [];
  for (let i = 0; i < done.length; i++) {
    const item = done[i];
    entries.push({
      name: String(i + 1).padStart(2, '0') + '-' + (item.downloadName || item.name.replace(/\.[a-z]+$/i, '') + '-processed.png'),
      url: item.blobUrl,
    });
  }

  const zipEntries = [];
  for (const entry of entries) {
    const response = await fetch(entry.url);
    if (!response.ok) throw new Error('Could not read a batch result');
    const buf = new Uint8Array(await response.arrayBuffer());
    zipEntries.push({ name: entry.name, data: buf });
  }
  const zip = makeZip(zipEntries);
  const blob = new Blob([zip], { type: 'application/zip' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = zipName;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

/** Load files and thumbnails; full-size images are decoded one at a time during processing. */
export async function loadBatchFiles(fileList, onThumbReady) {
  if (batch.running) return [];
  const files = Array.from(fileList || []);
  if (!files.length) return [];

  const generation = ++loadGeneration;
  revokeBatchUrls();
  for (const old of batch.items) old.bitmap?.close?.();
  batch.items = [];
  if (files.length > MAX_BATCH) {
    const box = document.getElementById('toasts');
    if (box) {
      const notice = document.createElement('div');
      notice.className = 'toast';
      notice.setAttribute('role', 'status');
      notice.textContent = t('batch.limit', { limit: MAX_BATCH });
      box.appendChild(notice);
      setTimeout(() => notice.remove(), 5000);
    }
  }
  const items = [];
  for (const f of files.slice(0, MAX_BATCH)) {
    let bmp;
    try {
      if (!/^image\/(png|jpeg|jpg|webp)$/.test(f.type)) throw new Error(t('batch.readError'));
      bmp = await decodeImage(f);
      if (generation !== loadGeneration) return [];
      const tc = document.createElement('canvas');
      tc.width = 96;
      tc.height = 96;
      tc.getContext('2d').drawImage(bmp, 0, 0, 96, 96);
      const thumbUrl = tc.toDataURL('image/png');
      const item = { name: f.name, file: f, bitmap: null, thumbUrl, status: 'queued', blobUrl: null, downloadName: null, err: null };
      items.push(item);
      if (onThumbReady) onThumbReady(item);
    } catch {
      if (generation !== loadGeneration) return [];
      items.push({ name: f.name, bitmap: null, status: 'error', err: t('batch.readError') });
    } finally {
      bmp?.close?.();
    }
  }
  if (generation !== loadGeneration) return [];
  batch.items = items;
  return items;
}

/** Revoke all blob URLs in batch items. */
export function revokeBatchUrls() {
  for (const item of batch.items) {
    if (item.thumbUrl?.startsWith('blob:')) URL.revokeObjectURL(item.thumbUrl);
    if (item.blobUrl) URL.revokeObjectURL(item.blobUrl);
  }
}
