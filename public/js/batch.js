/* Tools AI — Shared batch processing module for client-side tools */
import { makeZip } from './zip.js';

const MAX_BATCH = 12;

export const batch = {
  items: [],
  running: false,
  mode: null, // 'compress' | 'grayscale' | 'rotate' | 'resize' | 'crop' | 'adjust' | 'filter'
  processFn: null, // async (item, onProgress) => { blobUrl: string }
  onProgress: null,
  onComplete: null,
};

export function resetBatch() {
  batch.items = [];
  batch.running = false;
  batch.mode = null;
  batch.processFn = null;
  batch.onProgress = null;
  batch.onComplete = null;
}

/** Render batch grid into a container element. */
export function renderBatchGrid(container, opts = {}) {
  const {
    showStatus = true,
    showDownload = true,
    showRemove = true,
    itemName = (i) => i.name,
    ext = 'png',
  } = opts;
  container.innerHTML = '';

  if (!batch.items.length) {
    container.innerHTML = '<div class="foot" style="color:var(--muted);font-size:12.5px">No items in batch.</div>';
    return;
  }

  const grid = document.createElement('div');
  grid.className = 'batchgrid';

  for (const item of batch.items) {
    const card = document.createElement('div');
    card.className = 'batch-item' + (item.status === 'done' ? ' done' : item.status === 'error' ? ' error' : '');

    const thumb = document.createElement('img');
    thumb.className = 'batch-thumb';
    thumb.src = item.thumbUrl || '';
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
      st.textContent = item.status || '';
      st.style.color = item.status === 'done' ? 'var(--ok-fg)' : item.status === 'error' ? 'var(--err-fg)' : 'var(--muted)';
      meta.appendChild(st);
    }
    card.appendChild(meta);

    if (showDownload && item.blobUrl) {
      const dl = document.createElement('a');
      dl.className = 'iconbtn';
      dl.href = item.blobUrl;
      dl.download = item.downloadName || (item.name.replace(/\.[a-z]+$/i, '') + `-processed.${ext}`);
      dl.textContent = '↓';
      dl.setAttribute('aria-label', 'Download ' + itemName(item));
      card.appendChild(dl);
    }

    if (showRemove) {
      const rm = document.createElement('button');
      rm.className = 'iconbtn danger';
      rm.textContent = '✕';
      rm.setAttribute('aria-label', 'Remove ' + itemName(item));
      rm.addEventListener('click', () => {
        if (item.thumbUrl) URL.revokeObjectURL(item.thumbUrl);
        if (item.blobUrl) URL.revokeObjectURL(item.blobUrl);
        batch.items = batch.items.filter((it) => it !== item);
        renderBatchGrid(container, opts);
        if (batch.onComplete) batch.onComplete(batch.items.length);
      });
      card.appendChild(rm);
    }

    grid.appendChild(card);
  }
  container.appendChild(grid);
}

/** Run batch processing for all pending items. */
export async function runBatch() {
  if (batch.running || !batch.processFn) return;
  batch.running = true;

  let ok = 0;
  for (const item of batch.items) {
    if (item.blobUrl) continue;
    item.status = 'processing';
    if (batch.onProgress) batch.onProgress(item, 0);
    try {
      const result = await batch.processFn(item, (p) => {
        if (batch.onProgress) batch.onProgress(item, p);
      });
      if (result.blobUrl) {
        item.blobUrl = result.blobUrl;
        item.downloadName = result.downloadName || item.downloadName;
        item.status = 'done';
        ok++;
      } else {
        item.status = 'error';
        item.err = result.error || 'Unknown error';
      }
    } catch (err) {
      console.error('batch item failed', err);
      item.status = 'error';
      item.err = (err.message || String(err)).slice(0, 40);
    }
    if (batch.onProgress) batch.onProgress(item, 100);
  }
  batch.running = false;
  if (batch.onComplete) batch.onComplete(ok, batch.items.length);
}

/** Download all completed items as a ZIP. */
export function downloadBatchZip(zipName = 'batch.zip') {
  const done = batch.items.filter((i) => i.blobUrl);
  if (!done.length) return;

  const entries = [];
  for (let i = 0; i < done.length; i++) {
    const item = done[i];
    entries.push({
      name: String(i + 1).padStart(2, '0') + '-' + (item.downloadName || item.name.replace(/\.[a-z]+$/i, '') + '-processed.png'),
      url: item.blobUrl,
    });
  }

  // Fetch each blob and add to zip
  (async () => {
    const zipEntries = [];
    for (const entry of entries) {
      try {
        const buf = new Uint8Array(await (await fetch(entry.url)).arrayBuffer());
        zipEntries.push({ name: entry.name, data: buf });
      } catch {}
    }
    const zip = makeZip(zipEntries);
    const blob = new Blob([zip], { type: 'application/zip' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = zipName;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  })();
}

/** Load files into batch mode. Returns array of bitmaps. */
export async function loadBatchFiles(fileList, onThumbReady) {
  const files = Array.from(fileList || []).filter((f) => /^image\/(png|jpeg|jpg|webp)$/.test(f.type));
  if (!files.length) return [];

  const items = [];
  for (const f of files.slice(0, MAX_BATCH)) {
    try {
      const bmp = await createImageBitmap(f);
      const tc = document.createElement('canvas');
      tc.width = 96;
      tc.height = 96;
      tc.getContext('2d').drawImage(bmp, 0, 0, 96, 96);
      const thumbUrl = tc.toDataURL('image/png');
      items.push({
        name: f.name,
        bitmap: bmp,
        thumbUrl,
        status: 'queued',
        blobUrl: null,
        downloadName: null,
        err: null,
      });
      if (onThumbReady) onThumbReady(items[items.length - 1]);
    } catch {
      /* skip unreadable file */
    }
  }
  if (files.length > MAX_BATCH) {
    // Toast will be shown by caller
  }
  batch.items = items;
  return items;
}

/** Revoke all blob URLs in batch items. */
export function revokeBatchUrls() {
  for (const item of batch.items) {
    if (item.thumbUrl) URL.revokeObjectURL(item.thumbUrl);
    if (item.blobUrl) URL.revokeObjectURL(item.blobUrl);
  }
}
