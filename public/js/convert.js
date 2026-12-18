/* Image format and PDF conversion. Image bytes stay in this browser. */
import { t } from './i18n.js';
import { bootChrome, setStatus, toast } from './ui.js';
import { makeZip } from './zip.js';
import { buildPdfFromJpegs } from './pdf-writer.js';

const MAX_FILES = 12;
const MAX_FILE_BYTES = 64 * 1024 * 1024;
const MAX_TOTAL_INPUT_BYTES = 96 * 1024 * 1024;
const MAX_IMAGE_PIXELS = 40_000_000;
const MAX_TOTAL_IMAGE_PIXELS = 60_000_000;
const MAX_PDF_PAGES = 50;
const MAX_PDF_PAGE_PIXELS = 12_000_000;
const MAX_PDF_TOTAL_PIXELS = 48_000_000;
const MAX_OUTPUT_BYTES = 48 * 1024 * 1024;
const IMAGE_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/avif']);
const MIME = { png: 'image/png', jpeg: 'image/jpeg', webp: 'image/webp', avif: 'image/avif' };
const EXT = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/avif': 'avif' };
const $ = (selector) => document.querySelector(selector);

bootChrome();

const mode = $('#mode');
const format = $('#format');
const quality = $('#quality');
const qualityValue = $('#qualityValue');
const qualityWrap = $('#qualityWrap');
const fileInput = $('#fileInput');
const dropzone = $('#dropzone');
const convertButton = $('#convertBtn');
const clearButton = $('#clearBtn');
const statusLine = $('#statusLine');
const progress = $('#progress');
const progressBar = $('#progress > div');
const fileSummary = $('#fileSummary');
const resultStatus = $('#resultStatus');
const results = $('#results');
let selectedFiles = [];
let objectUrls = [];
let processing = false;
let pdfModulePromise;

function revokeResultUrls() {
  for (const url of objectUrls) URL.revokeObjectURL(url);
  objectUrls = [];
}

function clearResults() {
  revokeResultUrls();
  results.replaceChildren();
  resultStatus.textContent = '';
}

function safeStem(name) {
  return name.replace(/\.[^.]+$/, '').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').trim().slice(0, 100) || 'converted';
}

function resetProgress() {
  progressBar.style.width = '0%';
  progress.setAttribute('aria-valuenow', '0');
  progress.setAttribute('aria-label', t('cv.progress'));
}

function updateControls() {
  const isRaster = mode.value === 'raster';
  const isPdf = mode.value === 'pdf';
  qualityWrap.classList.toggle('hidden', format.value === 'png');
  fileInput.accept = isRaster ? 'application/pdf,.pdf' : 'image/png,image/jpeg,image/webp,image/avif';
  fileInput.setAttribute('aria-label', t('cv.fileLabel'));
  dropzone.setAttribute('aria-label', t('cv.chooseFiles'));
  const hint = document.querySelector('#dropzone .sub');
  if (hint) hint.textContent = t(isRaster ? 'cv.dropHintPdf' : 'cv.dropHintImages');
  $('#pdfPrivacy').classList.toggle('hidden', !isRaster);
  if (!processing) {
    convertButton.disabled = selectedFiles.length === 0;
    clearButton.disabled = selectedFiles.length === 0;
    mode.disabled = false;
    format.disabled = isPdf;
    fileInput.disabled = false;
  }
  if (isPdf) format.value = 'jpeg';
}

function setSelected(files) {
  if (processing) return;
  const incoming = Array.from(files || []);
  if (!incoming.length) return;
  if (incoming.length > MAX_FILES) { toast(t('cv.tooManyFiles'), 'err'); return; }
  if (incoming.some(file => file.size > MAX_FILE_BYTES)) { toast(t('cv.fileTooLarge'), 'err'); return; }
  const isRaster = mode.value === 'raster';
  const typeOK = incoming.every(file => isRaster
    ? file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf')
    : IMAGE_TYPES.has(file.type));
  if (!typeOK) { toast(t(isRaster ? 'cv.invalidPdf' : 'cv.invalidImage'), 'err'); return; }
  const total = incoming.reduce((sum, file) => sum + file.size, 0);
  if (total > MAX_TOTAL_INPUT_BYTES) { toast(t('cv.fileTooLarge'), 'err'); return; }
  selectedFiles = incoming;
  clearResults();
  fileSummary.textContent = t('cv.filesSelected', { count: selectedFiles.length });
  statusLine.textContent = t('status.idle');
  resetProgress();
  updateControls();
}

function clearSelection() {
  if (processing) return;
  selectedFiles = [];
  fileInput.value = '';
  fileSummary.textContent = t('cv.noFiles');
  statusLine.textContent = t('status.idle');
  resetProgress();
  clearResults();
  updateControls();
}

function blobFromCanvas(canvas, mime, q) {
  return new Promise((resolve, reject) => canvas.toBlob((blob) => {
    if (!blob) return reject(new Error(t('cv.invalidImage')));
    if (blob.type !== mime) return reject(new Error(t('cv.unsupportedFormat', { format: mime.split('/')[1].toUpperCase() })));
    resolve(blob);
  }, mime, q));
}

async function decodeImage(file) {
  if (!IMAGE_TYPES.has(file.type)) throw new Error(t('cv.invalidImage'));
  let bitmap;
  try { bitmap = await createImageBitmap(file); }
  catch { throw new Error(t('cv.invalidImage')); }
  if (bitmap.width * bitmap.height > MAX_IMAGE_PIXELS) {
    bitmap.close?.();
    throw new Error(t('cv.imageTooLarge'));
  }
  return bitmap;
}

async function convertImage(file, target, q) {
  const bitmap = await decodeImage(file);
  const canvas = document.createElement('canvas');
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  const context = canvas.getContext('2d');
  if (target === 'image/jpeg') {
    context.fillStyle = '#fff';
    context.fillRect(0, 0, canvas.width, canvas.height);
  }
  context.drawImage(bitmap, 0, 0);
  bitmap.close?.();
  const blob = await blobFromCanvas(canvas, target, q);
  canvas.width = canvas.height = 0;
  return blob;
}

async function makeJpegPage(file, q) {
  const bitmap = await decodeImage(file);
  const canvas = document.createElement('canvas');
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  const context = canvas.getContext('2d');
  context.fillStyle = '#fff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(bitmap, 0, 0);
  bitmap.close?.();
  const blob = await blobFromCanvas(canvas, 'image/jpeg', q);
  const page = { width: canvas.width, height: canvas.height, data: new Uint8Array(await blob.arrayBuffer()) };
  canvas.width = canvas.height = 0;
  return page;
}

async function loadPdfJs() {
  if (!pdfModulePromise) {
    pdfModulePromise = import('/vendor/pdfjs/pdf.min.mjs').then((pdfjs) => {
      pdfjs.GlobalWorkerOptions.workerSrc = '/vendor/pdfjs/pdf.worker.min.mjs';
      return pdfjs;
    });
  }
  return pdfModulePromise;
}

async function pdfToImages(file, target, q) {
  const pdfjs = await loadPdfJs();
  const task = pdfjs.getDocument({
    data: new Uint8Array(await file.arrayBuffer()),
    cMapUrl: '/vendor/pdfjs/cmaps/',
    cMapPacked: true,
    standardFontDataUrl: '/vendor/pdfjs/standard_fonts/',
    useWasm: false,
    isEvalSupported: false,
    enableXfa: false,
    stopAtErrors: true,
    maxImageSize: MAX_PDF_PAGE_PIXELS,
  });
  let pdf;
  const outputs = [];
  let renderedPixels = 0;
  let outputBytes = 0;
  const stem = safeStem(file.name);
  try {
    pdf = await task.promise;
    if (pdf.numPages > MAX_PDF_PAGES) throw new Error(t('cv.pdfPageLimit'));
    for (let i = 1; i <= pdf.numPages; i++) {
      const page = await pdf.getPage(i);
      const base = page.getViewport({ scale: 1 });
      const scale = Math.min(2, Math.sqrt(MAX_PDF_PAGE_PIXELS / (base.width * base.height)));
      const viewport = page.getViewport({ scale });
      const width = Math.max(1, Math.ceil(viewport.width));
      const height = Math.max(1, Math.ceil(viewport.height));
      const pixels = width * height;
      if (renderedPixels + pixels > MAX_PDF_TOTAL_PIXELS) throw new Error(t('cv.pdfPixelLimit'));
      renderedPixels += pixels;
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      await page.render({ canvas, canvasContext: canvas.getContext('2d'), viewport }).promise;
      const blob = await blobFromCanvas(canvas, target, q);
      outputBytes += blob.size;
      if (outputBytes > MAX_OUTPUT_BYTES) throw new Error(t('cv.fileTooLarge'));
      const name = `${stem}-${t('cv.pageName', { page: i })}.${EXT[target]}`;
      outputs.push({ name, blob, mime: target });
      canvas.width = canvas.height = 0;
      page.cleanup();
      updateProgress((i / pdf.numPages) * 100);
    }
  } catch (error) {
    if (error?.name === 'PasswordException' || error?.name === 'InvalidPDFException' || error?.name === 'MissingPDFException') {
      throw new Error(t('cv.invalidPdf'));
    }
    throw error;
  } finally {
    try { await task.destroy(); } catch {}
    try { await pdf?.cleanup(); } catch {}
  }
  return outputs;
}

function updateProgress(pct) {
  const value = Math.max(0, Math.min(100, Math.round(pct)));
  progressBar.style.width = `${value}%`;
  progress.setAttribute('aria-valuenow', String(value));
  progress.setAttribute('aria-label', t('a11y.progress', { pct: value }));
}

function renderResults(outputs) {
  clearResults();
  if (!outputs.length) return;
  for (const item of outputs) {
    const card = document.createElement('div');
    card.className = 'convert-result';
    if (item.mime?.startsWith('image/')) {
      const image = document.createElement('img');
      const previewUrl = URL.createObjectURL(item.blob);
      objectUrls.push(previewUrl);
      image.src = previewUrl;
      image.alt = item.name;
      card.appendChild(image);
    }
    const url = URL.createObjectURL(item.blob);
    objectUrls.push(url);
    const link = document.createElement('a');
    link.href = url;
    link.download = item.name;
    link.textContent = t('cv.resultFile', { name: item.name });
    card.appendChild(link);
    results.appendChild(card);
  }
  if (outputs.length > 1) {
    resultStatus.textContent = t('cv.complete', { count: outputs.length });
    const zipButton = document.createElement('button');
    zipButton.className = 'iconbtn primary';
    zipButton.textContent = t('cv.downloadZip');
    zipButton.addEventListener('click', async () => {
      zipButton.disabled = true;
      try {
        const entries = [];
        for (let i = 0; i < outputs.length; i++) entries.push({ name: outputs[i].name, data: new Uint8Array(await outputs[i].blob.arrayBuffer()) });
        const bytes = makeZip(entries);
        const zip = new Blob([bytes], { type: 'application/zip' });
        const href = URL.createObjectURL(zip);
        objectUrls.push(href);
        const anchor = document.createElement('a');
        anchor.href = href;
        anchor.download = 'converted-images.zip';
        anchor.click();
      } catch (error) { toast(t('cv.conversionError', { msg: error.message }), 'err'); }
      finally { zipButton.disabled = false; }
    });
    resultStatus.appendChild(zipButton);
  } else resultStatus.textContent = t('cv.complete', { count: 1 });
}

function setBusy(value) {
  processing = value;
  mode.disabled = value;
  format.disabled = value || mode.value === 'pdf';
  quality.disabled = value;
  fileInput.disabled = value;
  convertButton.disabled = value || selectedFiles.length === 0;
  clearButton.disabled = value || selectedFiles.length === 0;
  dropzone.setAttribute('aria-disabled', String(value));
}

async function runConversion() {
  if (processing || !selectedFiles.length) return;
  const files = selectedFiles.slice();
  const totalBytes = files.reduce((sum, file) => sum + file.size, 0);
  if (files.length > MAX_FILES || totalBytes > MAX_TOTAL_INPUT_BYTES) { toast(t(files.length > MAX_FILES ? 'cv.tooManyFiles' : 'cv.fileTooLarge'), 'err'); return; }
  const currentMode = mode.value;
  const target = currentMode === 'pdf' ? 'image/jpeg' : MIME[format.value];
  const q = Number(quality.value) / 100;
  const outputs = [];
  let decodedPixels = 0;
  let outputBytes = 0;
  clearResults();
  setBusy(true);
  setStatus('cv.working', { current: 1, total: files.length });
  resetProgress();
  try {
    if (currentMode === 'pdf') {
      const pages = [];
      for (let i = 0; i < files.length; i++) {
        setStatus('cv.working', { current: i + 1, total: files.length });
        const bitmap = await decodeImage(files[i]);
        decodedPixels += bitmap.width * bitmap.height;
        if (decodedPixels > MAX_TOTAL_IMAGE_PIXELS) { bitmap.close?.(); throw new Error(t('cv.imageTooLarge')); }
        const canvas = document.createElement('canvas');
        canvas.width = bitmap.width; canvas.height = bitmap.height;
        const context = canvas.getContext('2d');
        context.fillStyle = '#fff'; context.fillRect(0, 0, canvas.width, canvas.height);
        context.drawImage(bitmap, 0, 0); bitmap.close?.();
        const jpeg = await blobFromCanvas(canvas, 'image/jpeg', q);
        const data = new Uint8Array(await jpeg.arrayBuffer());
        outputBytes += data.length;
        if (outputBytes > MAX_OUTPUT_BYTES) throw new Error(t('cv.fileTooLarge'));
        pages.push({ width: canvas.width, height: canvas.height, data });
        canvas.width = canvas.height = 0;
        updateProgress(((i + 1) / files.length) * 80);
      }
      if (pages.length > MAX_FILES) throw new Error(t('cv.tooManyFiles'));
      const bytes = buildPdfFromJpegs(pages);
      if (bytes.length > MAX_OUTPUT_BYTES) throw new Error(t('cv.fileTooLarge'));
      const blob = new Blob([bytes], { type: 'application/pdf' });
      outputs.push({ name: `${safeStem(files[0].name)}${files.length > 1 ? '-combined' : ''}.pdf`, blob, mime: 'application/pdf' });
    } else if (currentMode === 'raster') {
      for (let i = 0; i < files.length; i++) {
        setStatus('cv.working', { current: i + 1, total: files.length });
        const converted = await pdfToImages(files[i], target, q);
        outputs.push(...converted);
        outputBytes += converted.reduce((sum, output) => sum + output.blob.size, 0);
        if (outputBytes > MAX_OUTPUT_BYTES) throw new Error(t('cv.fileTooLarge'));
        updateProgress(((i + 1) / files.length) * 90);
      }
    } else {
      for (let i = 0; i < files.length; i++) {
        setStatus('cv.working', { current: i + 1, total: files.length });
        const blob = await convertImage(files[i], target, q);
        outputBytes += blob.size;
        if (outputBytes > MAX_OUTPUT_BYTES) throw new Error(t('cv.fileTooLarge'));
        outputs.push({ name: `${safeStem(files[i].name)}.${EXT[target]}`, blob, mime: target });
        updateProgress(((i + 1) / files.length) * 90);
      }
    }
    updateProgress(100);
    renderResults(outputs);
    statusLine.textContent = t('cv.complete', { count: outputs.length });
  } catch (error) {
    console.error('conversion failed', error);
    statusLine.textContent = t('status.error');
    const message = error?.message || t('cv.invalidImage');
    toast(t('cv.conversionError', { msg: message }), 'err');
    clearResults();
  } finally {
    setBusy(false);
  }
}

mode.addEventListener('change', () => { clearSelection(); updateControls(); });
format.addEventListener('change', () => { updateControls(); });
quality.addEventListener('input', () => { qualityValue.value = quality.value; });
fileInput.addEventListener('change', () => { setSelected(fileInput.files); fileInput.value = ''; });
dropzone.addEventListener('click', () => fileInput.click());
dropzone.addEventListener('keydown', (event) => {
  if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); fileInput.click(); }
});
dropzone.addEventListener('dragover', (event) => { event.preventDefault(); dropzone.classList.add('drag'); });
dropzone.addEventListener('dragleave', () => dropzone.classList.remove('drag'));
dropzone.addEventListener('drop', (event) => {
  event.preventDefault();
  dropzone.classList.remove('drag');
  setSelected(event.dataTransfer.files);
});
convertButton.addEventListener('click', () => void runConversion());
clearButton.addEventListener('click', clearSelection);
window.addEventListener('pagehide', revokeResultUrls);

updateControls();
