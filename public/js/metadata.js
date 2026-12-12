/* Tools AI — Image Metadata tool page (100% client-side) */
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

/* ---------------------------------------------------------- metadata parsing helpers */
function getString(bytes, start, end) {
  let s = '';
  for (let i = start; i < end && i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
  return s;
}
function readUint16(bytes, offset, le) { return le ? bytes[offset] | (bytes[offset + 1] << 8) : (bytes[offset] << 8) | bytes[offset + 1]; }
function readUint32(bytes, offset, le) {
  if (le) return bytes[offset] | (bytes[offset + 1] << 8) | (bytes[offset + 2] << 16) | (bytes[offset + 3] << 24);
  return (bytes[offset] << 24) | (bytes[offset + 1] << 16) | (bytes[offset + 2] << 8) | bytes[offset + 3];
}
function readRational(bytes, offset, le) {
  const num = readUint32(bytes, offset, le);
  const den = readUint32(bytes, offset + 4, le);
  return den === 0 ? 0 : num / den;
}

const EXIF_TAGS = {
  0x0100: 'ImageWidth', 0x0101: 'ImageHeight', 0x0102: 'BitsPerSample', 0x0103: 'Compression',
  0x0106: 'PhotometricInterpretation', 0x0112: 'Orientation', 0x0115: 'SamplesPerPixel',
  0x0116: 'RowsPerStrip', 0x0117: 'StripByteCounts', 0x0118: 'MinSampleValue', 0x0119: 'MaxSampleValue',
  0x011A: 'XResolution', 0x011B: 'YResolution', 0x011C: 'PlanarConfiguration', 0x0128: 'Unit',
  0x0131: 'Software', 0x0132: 'DateTime', 0x013B: 'Artist', 0x013E: 'WhitePoint', 0x013F: 'PrimaryChromaticities',
  0x0201: 'JPEGInterchangeFormat', 0x0202: 'JPEGInterchangeFormatLength',
  0x8298: 'Copyright', 0x8769: 'ExifOffset', 0x8825: 'GPSOffset',
  0x9000: 'ExifVersion', 0x9093: 'OriginDateTime', 0x9201: 'ShutterSpeedValue', 0x9202: 'ApertureValue',
  0x9203: 'BrightnessValue', 0x9204: 'ExposureBias', 0x9209: 'Flash', 0x920A: 'FocalLength',
  0x927C: 'MakerNote', 0x9290: 'SubSecTime', 0x9291: 'SubSecTimeOriginal', 0x9292: 'SubSecTimeDigitized',
  0xA000: 'FlashpixVersion', 0xA001: 'ColorSpace', 0xA002: 'PixelXDimension', 0xA003: 'PixelYDimension',
  0xA004: 'RelatedSoundFile', 0xA005: 'InteropOffset', 0xA20B: 'FlashEnergy', 0xA20C: 'SpatialFrequencyResponse',
  0xA20F: 'FocalPlaneXResolution', 0xA210: 'FocalPlaneYResolution', 0xA214: 'SubjectLocation',
  0xA217: 'ExposureIndex', 0xA21B: 'SensingMethod', 0xA300: 'FileSource', 0xA301: 'SceneType',
  0xA302: 'CFAPattern', 0xA401: 'CustomRendered', 0xA402: 'ExposureMode', 0xA403: 'WhiteBalance',
  0xA404: 'DigitalZoomRatio', 0xA405: 'FocalLengthIn35mm', 0xA406: 'SceneCaptureType', 0xA407: 'GainControl',
  0xA408: 'Contrast', 0xA409: 'Saturation', 0xA40A: 'Sharpness', 0xA40B: 'DeviceSettingDescription',
  0xA40C: 'SubjectDistance', 0xA40D: 'SubjectArea', 0xA40E: 'MakerNote', 0xA420: 'ImageUniqueID',
};

const GPS_TAGS = {
  0x0000: 'GPSVersionID', 0x0001: 'GPSLatitudeRef', 0x0002: 'GPSLatitude', 0x0003: 'GPSLongitudeRef',
  0x0004: 'GPSLongitude', 0x0005: 'GPSAltitudeRef', 0x0006: 'GPSAltitude', 0x0007: 'GPSTimeStamp',
  0x0008: 'GPSSatellites', 0x0009: 'GPSStatus', 0x000A: 'GPSMeasureMode', 0x000B: 'GPSDOP',
  0x000C: 'GPSSpeedRef', 0x000D: 'GPSSpeed', 0x000E: 'GPSTrackRef', 0x000F: 'GPSTrack',
  0x0010: 'GPSImgDirectionRef', 0x0011: 'GPSImgDirection', 0x0012: 'GPSMapDatum',
  0x0013: 'GPSDestLatitudeRef', 0x0014: 'GPSDestLatitude', 0x0015: 'GPSDestLongitudeRef',
  0x0016: 'GPSDestLongitude', 0x0017: 'GPSDestBearingRef', 0x0018: 'GPSDestBearing',
  0x0019: 'GPSDestDistanceRef', 0x001A: 'GPSDestDistance', 0x001B: 'GPSProcessingMethod',
  0x001C: 'GPSAreaInformation', 0x001D: 'GPSDateStamp', 0x001E: 'GPSDifferential',
};

function parseExif(dv, offset, le) {
  const tags = {};
  if (dv.getUint16(offset, le) !== 0x4949 && dv.getUint16(offset, le) !== 0x4D4D) return tags;
  const ifdOffset = dv.getUint32(offset + 4, le) + offset;
  const numEntries = dv.getUint16(ifdOffset, le);
  for (let i = 0; i < numEntries; i++) {
    const eo = ifdOffset + 2 + i * 12;
    const tag = dv.getUint16(eo, le);
    const type = dv.getUint16(eo + 2, le);
    const count = dv.getUint32(eo + 4, le);
    const voff = dv.getUint32(eo + 8, le);
    let value;
    if (type === 1) value = count <= 4 ? dv.getUint8(voff) : null;
    else if (type === 2) value = count <= 4 ? String.fromCharCode(dv.getUint8(voff), dv.getUint8(voff + 1), dv.getUint8(voff + 2), dv.getUint8(voff + 3)) : null;
    else if (type === 3) value = dv.getUint16(voff, le);
    else if (type === 4) value = dv.getUint32(voff, le);
    else if (type === 5) {
      const num = dv.getUint32(voff, le);
      const den = dv.getUint32(voff + 4, le);
      value = den === 0 ? 0 : num / den;
    } else value = null;
    tags[EXIF_TAGS[tag] || `Tag_0x${tag.toString(16)}`] = value;
  }
  return tags;
}

function parseMetadata(buf, fileName, mime) {
  const bytes = new Uint8Array(buf);
  const meta = { fileName, fileSize: bytes.length, mime, width: null, height: null,
    format: mime.split('/')[1]?.toUpperCase() || 'UNKNOWN', exif: {}, gps: {}, other: {} };

  if (mime === 'image/jpeg' || (bytes[0] === 0xFF && bytes[1] === 0xD8)) {
    meta.format = 'JPEG';
    let off = 2;
    while (off < bytes.length) {
      const marker = (bytes[off] << 8) | bytes[off + 1];
      if (marker === 0xFFE1) {
        const len = readUint16(bytes, off + 2, false);
        const exifData = bytes.slice(off + 4, off + 2 + len);
        if (getString(exifData, 0, 4) === 'Exif') {
          const dv = new DataView(exifData.buffer, exifData.byteOffset + 6, exifData.byteLength - 6);
          const le = dv.getUint16(0, false) === 0x4949;
          meta.exif = parseExif(dv, 0, le);
          if (meta.exif.GPSOffset) {
            const go = 6 + meta.exif.GPSOffset;
            const gdv = new DataView(exifData.buffer, exifData.byteOffset + go, exifData.byteLength - go);
            const gle = gdv.getUint16(0, false) === 0x4949;
            meta.gps = parseExif(gdv, 0, gle);
          }
        }
      } else if (marker === 0xFFC0 || marker === 0xFFC2) {
        meta.height = readUint16(bytes, off + 5, false);
        meta.width = readUint16(bytes, off + 7, false);
        break;
      }
      if ((marker & 0xFF00) !== 0xFF00) break;
      const segLen = readUint16(bytes, off + 2, false);
      off += 2 + segLen;
    }
  } else if (mime === 'image/png' || (bytes[0] === 0x89 && bytes[1] === 0x50)) {
    meta.format = 'PNG';
    let off = 8;
    while (off + 8 <= bytes.length) {
      const len = readUint32(bytes, off, false);
      const type = getString(bytes, off + 4, off + 8);
      if (type === 'IHDR') { meta.width = readUint32(bytes, off + 8, false); meta.height = readUint32(bytes, off + 12, false); }
      if (type === 'tEXt' || type === 'zTXt' || type === 'iTXt') {
        const ke = bytes.indexOf(0, off + 8);
        const keyword = getString(bytes, off + 8, ke);
        const vs = ke + 1;
        const value = getString(bytes, vs, vs + len - (ke - off - 8) - 1);
        meta.other[keyword] = value;
      }
      off += 12 + len;
    }
  } else if (mime === 'image/webp' || getString(bytes, 0, 4) === 'RIFF') {
    meta.format = 'WEBP';
    let off = 12;
    while (off + 8 <= bytes.length) {
      const len = readUint32(bytes, off, true);
      const type = getString(bytes, off + 4, off + 8);
      if (type === 'VP8 ') { meta.width = (bytes[off + 12] | (bytes[off + 13] << 8)) & 0x3FFF; meta.height = (bytes[off + 14] | (bytes[off + 15] << 8)) & 0x3FFF; break; }
      else if (type === 'VP8X') { meta.width = ((bytes[off + 16] | (bytes[off + 17] << 8)) | (bytes[off + 18] << 16)) & 0x3FFFFFFF; meta.height = ((bytes[off + 19] | (bytes[off + 20] << 8)) | (bytes[off + 21] << 16)) & 0x3FFFFFFF; }
      off += 12 + len + (len & 1);
    }
    let ex = 12;
    while (ex + 8 <= bytes.length) {
      const len = readUint32(bytes, ex, true);
      const type = getString(bytes, ex + 4, ex + 8);
      if (type === 'EXIF') {
        const exData = bytes.slice(ex + 12, ex + 12 + len - 4);
        if (getString(exData, 0, 4) === 'Exif') {
          const dv = new DataView(exData.buffer, exData.byteOffset + 6, exData.byteLength - 6);
          const le = dv.getUint16(0, false) === 0x4949;
          meta.exif = parseExif(dv, 0, le);
        }
      }
      ex += 12 + len + (len & 1);
    }
  }
  return meta;
}

function formatBytes(bytes, decimals = 1) {
  if (bytes === 0) return '0 B';
  const k = 1024; const dm = decimals < 0 ? 0 : decimals;
  const sizes = ['B', 'KB', 'MB', 'GB']; const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(dm)) + ' ' + sizes[i];
}

function formatGPS(val, ref) {
  if (!val || !ref) return null;
  const d = val[0], m = val[1], s = val[2];
  const dec = d + m / 60 + s / 3600;
  const sign = (ref === 'S' || ref === 'W') ? -1 : 1;
  return (dec * sign).toFixed(6);
}

/* ---------------------------------------------------------- load file */
async function loadFile(file) {
  setProgress(0);
  setStatus('md.loading');
  const bitmap = await createImageBitmap(file);
  state.bitmap = bitmap;
  state.origFile = file;
  state.origUrl = URL.createObjectURL(file);
  document.getElementById('viewOriginal')?.classList?.remove?.('hidden');
  document.getElementById('workspace')?.classList?.remove?.('hidden');
  document.getElementById('downloadBtn')?.classList?.add?.('hidden');
  setStatus('status.idle');
  setProgress(100);
  const buf = await file.arrayBuffer();
  state.metadata = parseMetadata(buf, file.name, file.type);
  renderMetadata(state.metadata);
  document.getElementById('downloadBtn')?.classList?.remove?.('hidden');
  setStatus('md.done');
}

async function loadFiles(fileList) {
  const files = Array.from(fileList || []);
  if (files.length === 1) {
    $('#batchPanel')?.classList?.add?.('hidden');
    $('#dropzone')?.classList?.remove?.('hidden');
    await loadFile(files[0]);
    return;
  }
  // Batch mode: read metadata from each file
  const results = [];
  let ok = 0;
  for (const f of files.slice(0, 12)) {
    try {
      const buf = await f.arrayBuffer();
      const meta = parseMetadata(buf, f.name, f.type);
      results.push({ name: f.name, meta, blobUrl: null, status: 'done' });
      ok++;
    } catch (e) {
      results.push({ name: f.name, meta: null, blobUrl: null, status: 'error', err: e.message });
    }
  }
  state.batchItems = results;
  state.batchMode = true;
  $('#dropzone')?.classList?.add?.('hidden');
  $('#workspace')?.classList?.add?.('hidden');
  $('#batchPanel')?.classList?.remove?.('hidden');
  renderBatchGrid();
  setStatus('md.batchDone', { ok, total: results.length });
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
  if (exifEntries.length === 0) {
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
      const latVals = [meta.gps.GPSLatitude?.[0] || 0, meta.gps.GPSLatitude?.[1] || 0, meta.gps.GPSLatitude?.[2] || 0];
      const lngVals = [meta.gps.GPSLongitude?.[0] || 0, meta.gps.GPSLongitude?.[1] || 0, meta.gps.GPSLongitude?.[2] || 0];
      const lat = formatGPS(latVals, meta.gps.GPSLatitudeRef);
      const lng = formatGPS(lngVals, meta.gps.GPSLongitudeRef);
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
  const otherEntries = Object.entries(meta.other);
  if (otherEntries.length === 0) {
    otherGrid.innerHTML = '<div class="metanone">' + t('md.noOther') + '</div>';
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
    st.textContent = item.status;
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
    if (e.target.files.length) loadFiles(e.target.files);
  });

  const dz = $('#dropzone');
  dz.addEventListener('click', () => $('#fileInput').click());
  dz.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); $('#fileInput').click(); } });
  dz.addEventListener('dragover', (e) => { e.preventDefault(); dz.classList.add('drag'); });
  dz.addEventListener('dragleave', () => dz.classList.remove('drag'));
  dz.addEventListener('drop', (e) => {
    e.preventDefault(); dz.classList.remove('drag');
    if (e.dataTransfer.files[0]) loadFiles(e.dataTransfer.files);
  });

  $('#downloadBtn').addEventListener('click', downloadMeta);

  // Batch controls: the page renders Run all / Download ZIP but nothing was bound to them.
  document.getElementById('batchRunBtn')?.addEventListener('click', () => {
    const done = state.batchItems.filter((i) => i.meta);
    const line = document.getElementById('batchProgress');
    if (line) line.textContent = t('md.batchDone', { ok: done.length, total: state.batchItems.length });
    document.getElementById('batchZipBtn')?.classList.toggle('hidden', !done.length);
  });
  document.getElementById('batchZipBtn')?.addEventListener('click', () => {
    const entries = state.batchItems
      .filter((i) => i.meta)
      .map((i) => ({
        name: i.name.replace(/\.[a-z]+$/i, '') + '-metadata.json',
        data: new TextEncoder().encode(JSON.stringify({ fileName: i.name, ...i.meta }, null, 2)),
      }));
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
