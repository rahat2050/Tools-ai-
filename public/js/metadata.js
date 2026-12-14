/* Tools AI — Image Metadata tool page (100% client-side) */
import { t, pick, setLang, getLang } from './i18n.js';
import * as store from './store.js';
import { makeZip } from './zip.js';
import { parseMetadata } from './metadata-parser.js';

const $ = (sel, root = document) => root.querySelector(sel);
const MAX_METADATA_FILE_BYTES = 64 * 1024 * 1024;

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

const state = {
  registry: null,
  tool: null,
  settings: null,
  bitmap: null,
  origFile: null,
  origUrl: null,
  metadata: null,
  busy: false,
  batchMode: false,
  batchItems: [],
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

function formatBytes(bytes, decimals = 1) {
  if (bytes === 0) return '0 B';
  const k = 1024; const dm = decimals < 0 ? 0 : decimals;
  const sizes = ['B', 'KB', 'MB', 'GB']; const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(dm)) + ' ' + sizes[i];
}

function formatGPS(val, ref) {
  if (!Array.isArray(val) || val.length !== 3 || !val.every(Number.isFinite) || !['N', 'S', 'E', 'W'].includes(ref)) return null;
  const d = val[0], m = val[1], s = val[2];
  if (d < 0 || d > (ref === 'N' || ref === 'S' ? 90 : 180) || m < 0 || m >= 60 || s < 0 || s >= 60 || (d === (ref === 'N' || ref === 'S' ? 90 : 180) && (m || s))) return null;
  const dec = d + m / 60 + s / 3600;
  const sign = (ref === 'S' || ref === 'W') ? -1 : 1;
  return (dec * sign).toFixed(6);
}

/* ---------------------------------------------------------- load file */
let loadId = 0;
async function loadFiles(fileList) {
  const files = Array.from(fileList || []);
  if (!files.length) return;
  const id = ++loadId;
  state.metadata = null;
  state.batchItems = [];
  $('#workspace').classList.add('hidden');
  $('#batchPanel').classList.add('hidden');
  $('#batchZipBtn').classList.add('hidden');
  setProgress(0);
  if (files.length > 12) toast(getLang() === 'bn' ? 'সর্বোচ্চ ১২টি ফাইল পড়া হবে; বাকিগুলো বাদ দেওয়া হয়েছে।' : 'Only the first 12 files will be read; the rest were skipped.', 'err');
  const selected = files.slice(0, 12);
  const results = [];
  for (const file of selected) {
    try {
      if (file.size > MAX_METADATA_FILE_BYTES) throw new Error(t('md.fileTooLarge'));
      const meta = parseMetadata(await file.arrayBuffer(), file.name, file.type);
      results.push({ name: file.name, meta, status: 'done' });
    } catch (error) {
      results.push({ name: file.name, meta: null, status: 'error', err: error.message });
    }
    if (id !== loadId) return;
  }
  if (selected.length === 1) {
    const result = results[0];
    if (!result.meta) {
      toast((getLang() === 'bn' ? 'ফাইল পড়া যায়নি: ' : 'Could not read file: ') + result.err, 'err');
      setStatus('status.idle');
      return;
    }
    state.origFile = selected[0];
    state.metadata = result.meta;
    renderMetadata(result.meta);
    $('#workspace').classList.remove('hidden');
    $('#downloadBtn').classList.remove('hidden');
    setProgress(100);
    setStatus('md.done');
    return;
  }
  state.batchItems = results;
  state.batchMode = true;
  $('#batchPanel').classList.remove('hidden');
  renderBatchGrid();
  const ok = results.filter(item => item.meta).length;
  $('#batchProgress').textContent = t('md.batchDone', { ok, total: results.length });
  $('#batchZipBtn').classList.toggle('hidden', !ok);
  toast(t('md.batchDone', { ok, total: results.length }), ok ? 'ok' : 'err');
}

/* ---------------------------------------------------------- render metadata */
function renderMetadata(meta) {
  const infoGrid = $('#infoGrid');
  infoGrid.innerHTML = '';
  const infoRows = [
    ['md.fileName', meta.fileName],
    ['md.fileSize', formatBytes(meta.fileSize)],
    ['md.format', meta.format],
    ['md.width', meta.width ? String(meta.width) : '—'],
    ['md.height', meta.height ? String(meta.height) : '—'],
  ];
  if (meta.width && meta.height) {
    infoRows.push(['md.aspectRatio', ((meta.width / meta.height).toFixed(2)) + ' : 1']);
    infoRows.push(['md.megapixels', ((meta.width * meta.height / 1000000).toFixed(2)) + ' MP']);
  }
  infoRows.forEach(([key, value]) => {
    const row = document.createElement('div');
    row.className = 'metarow';
    const k = document.createElement('span'); k.className = 'metakey'; k.textContent = t(key);
    const v = document.createElement('span'); v.className = 'metavalue'; v.textContent = value;
    row.appendChild(k); row.appendChild(v);
    infoGrid.appendChild(row);
  });

  const exifGrid = $('#exifGrid');
  exifGrid.innerHTML = '';
  const exifEntries = Object.entries(meta.exif);
  if (exifEntries.length === 0 && Object.keys(meta.gps).length === 0) {
    exifGrid.innerHTML = '<div class="metanone">' + t('md.noExif') + '</div>';
  } else {
    exifEntries.forEach(([key, value]) => {
      const row = document.createElement('div');
      row.className = 'metarow';
      const k = document.createElement('span'); k.className = 'metakey'; k.textContent = key;
      const v = document.createElement('span'); v.className = 'metavalue';
      v.textContent = typeof value === 'number' ? value.toFixed(4) : String(value);
      row.appendChild(k); row.appendChild(v);
      exifGrid.appendChild(row);
    });
    const gpsEntries = Object.entries(meta.gps);
    if (gpsEntries.length > 0) {
      for (const [key, value] of gpsEntries) {
        const row = document.createElement('div'); row.className = 'metarow';
        const k = document.createElement('span'); k.className = 'metakey'; k.textContent = key;
        const v = document.createElement('span'); v.className = 'metavalue'; v.textContent = String(value);
        row.append(k, v); exifGrid.appendChild(row);
      }
      const latVals = meta.gps.GPSLatitude;
      const lngVals = meta.gps.GPSLongitude;
      const lat = ['N', 'S'].includes(meta.gps.GPSLatitudeRef) ? formatGPS(latVals, meta.gps.GPSLatitudeRef) : null;
      const lng = ['E', 'W'].includes(meta.gps.GPSLongitudeRef) ? formatGPS(lngVals, meta.gps.GPSLongitudeRef) : null;
      if (lat !== null && lng !== null) {
        const row = document.createElement('div');
        row.className = 'metarow';
        const k = document.createElement('span'); k.className = 'metakey'; k.textContent = 'GPS Coordinates';
        const v = document.createElement('span'); v.className = 'metavalue'; v.textContent = `${lat}, ${lng}`;
        row.appendChild(k); row.appendChild(v);
        exifGrid.appendChild(row);
      }
    }
  }

  const otherGrid = $('#otherGrid');
  otherGrid.innerHTML = '';
  for (const warning of meta.warnings) {
    const row = document.createElement('div'); row.className = 'metarow';
    row.textContent = `⚠ ${warning}`; otherGrid.appendChild(row);
  }
  const otherEntries = Object.entries(meta.other);
  if (otherEntries.length === 0) {
    const empty = document.createElement('div'); empty.className = 'metanone'; empty.textContent = t('md.noOther'); otherGrid.appendChild(empty);
  } else {
    otherEntries.forEach(([key, value]) => {
      const row = document.createElement('div');
      row.className = 'metarow';
      const k = document.createElement('span'); k.className = 'metakey'; k.textContent = key;
      const v = document.createElement('span'); v.className = 'metavalue'; v.textContent = value;
      row.appendChild(k); row.appendChild(v);
      otherGrid.appendChild(row);
    });
  }
}

function renderBatchGrid() {
  const grid = $('#batchGrid');
  grid.innerHTML = '';
  if (!state.batchItems.length) {
    grid.innerHTML = '<div class="foot" style="color:var(--muted);font-size:12.5px">No items in batch.</div>';
    return;
  }
  const container = document.createElement('div');
  container.className = 'batchgrid';
  for (const item of state.batchItems) {
    const card = document.createElement('div');
    card.className = 'batch-item' + (item.status === 'done' ? ' done' : ' error');
    const meta = document.createElement('div'); meta.className = 'batch-meta';
    const nm = document.createElement('div'); nm.className = 'batch-name'; nm.textContent = item.name;
    meta.appendChild(nm);
    const st = document.createElement('div'); st.className = 'batch-status';
    st.textContent = item.status === 'error' ? `error: ${item.err}` : (item.meta.warnings.length ? `done · ${item.meta.warnings.join('; ')}` : item.status);
    st.style.color = item.status === 'done' ? 'var(--ok-fg)' : 'var(--danger)';
    meta.appendChild(st);
    card.appendChild(meta);
    const info = document.createElement('div');
    info.style.fontSize = '11px';
    info.style.color = 'var(--muted)';
    if (item.meta) {
      info.textContent = `${item.meta.format} · ${item.meta.width}×${item.meta.height} · ${formatBytes(item.meta.fileSize)}`;
    }
    card.appendChild(info);
    if (!item.meta) { container.appendChild(card); continue; }
    const dl = document.createElement('a');
    dl.className = 'iconbtn'; dl.textContent = '↓';
    dl.setAttribute('aria-label', 'Download metadata ' + item.name);
    card.appendChild(dl);
    dl.addEventListener('click', (e) => {
      e.preventDefault();
      const json = JSON.stringify({ fileName: item.name, ...item.meta }, null, 2);
      const blob = new Blob([json], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = item.name.replace(/\.[a-z]+$/i, '') + '-meta.json';
      document.body.appendChild(a); a.click(); document.body.removeChild(a);
      URL.revokeObjectURL(url);
    });
    container.appendChild(card);
  }
  grid.appendChild(container);
}

/* ---------------------------------------------------------- download metadata JSON */
function downloadMeta() {
  if (!state.metadata) return;
  const json = JSON.stringify(state.metadata, null, 2);
  const blob = new Blob([json], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = (state.origFile?.name || 'image').replace(/\.[a-z]+$/i, '') + '-metadata.json';
  document.body.appendChild(a); a.click(); document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

/* ---------------------------------------------------------- keyboard shortcuts */
window.addEventListener('keydown', (e) => {
  if (e.target.tagName === 'INPUT' && e.target.type === 'text') return;
  if ((e.ctrlKey || e.metaKey) && e.key === 's') { e.preventDefault(); $('#downloadBtn')?.click?.(); }
});

function reportLoadError(error) { console.error(error); toast(getLang() === 'bn' ? 'ফাইল পড়া যায়নি।' : 'Could not read file.', 'err'); }

/* ---------------------------------------------------------- boot */
async function boot() {
  bootChrome();
  state.registry = await store.getRegistry();
  const tool = state.registry.tools.find(t => t.id === 'metadata');
  state.tool = tool || null;
  document.getElementById('toolName').textContent = tool?.name || 'Image Metadata';
  document.getElementById('toolDesc').textContent = tool?.description || '';
  document.title = `${tool?.name || 'Image Metadata'} — ${t('nav.tools')}`;

  $('#fileInput').addEventListener('change', (e) => {
    if (e.target.files.length) void loadFiles(e.target.files).catch(reportLoadError);
    e.target.value = '';
  });

  const dz = $('#dropzone');
  dz.addEventListener('click', () => $('#fileInput').click());
  dz.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); $('#fileInput').click(); } });
  dz.addEventListener('dragover', (e) => { e.preventDefault(); dz.classList.add('drag'); });
  dz.addEventListener('dragleave', () => dz.classList.remove('drag'));
  dz.addEventListener('drop', (e) => {
    e.preventDefault(); dz.classList.remove('drag');
    if (e.dataTransfer.files[0]) void loadFiles(e.dataTransfer.files).catch(reportLoadError);
  });

  $('#downloadBtn').addEventListener('click', downloadMeta);

  document.getElementById('batchZipBtn')?.addEventListener('click', () => {
    const usedNames = new Set();
    const entries = state.batchItems
      .filter((i) => i.meta)
      .map((i) => {
        const base = i.name.replace(/[\\/]/g, '_').replace(/\.[a-z]+$/i, '') || 'image';
        let name = `${base}-metadata.json`, n = 2;
        while (usedNames.has(name)) name = `${base}-metadata-${n++}.json`;
        usedNames.add(name);
        return { name, data: new TextEncoder().encode(JSON.stringify({ fileName: i.name, ...i.meta }, null, 2)) };
      });
    if (!entries.length) return;
    const blob = new Blob([makeZip(entries)], { type: 'application/zip' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'image-metadata.zip';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  });
}

boot().catch((e) => { console.error(e); toast('Failed to load tool', 'err'); });
