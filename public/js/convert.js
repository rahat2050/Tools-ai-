/* Image format and PDF conversion. Image bytes stay in this browser. */
import { t } from './i18n.js';
import { bootChrome, setStatus, toast } from './ui.js';
import { makeZip } from './zip.js';
import { buildPdfFromJpegs } from './pdf-writer.js';
import { allPageNumbers, formatPageRange, normalizePageNumbers, parsePageRange, pdfRenderScale } from './pdf-page-utils.js';
import { startRocketProgress, setRocketProgress, finishRocketProgress, cancelRocketProgress } from './rocket-progress.js';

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
const FORMAT_KEYS = ['png', 'jpeg', 'webp', 'avif'];
const MATRIX_INPUTS = [...FORMAT_KEYS, 'pdf'];
const MATRIX_OUTPUTS = [...FORMAT_KEYS, 'pdf'];
const $ = (selector) => document.querySelector(selector);

bootChrome();

const mode = $('#mode');
const format = $('#format');
const quality = $('#quality');
const qualityValue = $('#qualityValue');
const qualityWrap = $('#qualityWrap');
const pdfScaleWrap = $('#pdfScaleWrap');
const pdfScale = $('#pdfScale');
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
let pdfPageSessions = [];
let pdfPageSelectionToken = 0;
const encoderSupport = { webp: null, avif: null };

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
  setRocketProgress(0);
}

function formatName(key) {
  return key === 'pdf' ? 'PDF' : key.toUpperCase();
}

function matrixStatus(input, output) {
  if (input === 'pdf' && output === 'pdf') return 'unavailable';
  if (output === 'webp' || output === 'avif') {
    if (encoderSupport[output] === false) return 'unsupported';
    if (encoderSupport[output] === null) return 'checking';
  }
  return 'supported';
}

function matrixStatusText(output, status) {
  if (status === 'unavailable') return t('cv.matrixNotSupported');
  if (status === 'checking') return t('cv.encoderChecking');
  if (status === 'unsupported') return t('cv.unsupportedFormat', { format: formatName(output) });
  return t('cv.matrixSupported');
}

function matrixSymbol(status) {
  return { supported: '✓', unsupported: '!', checking: '…', unavailable: '—' }[status];
}

function isMatrixCellActive(input, output) {
  if (mode.value === 'image') return input !== 'pdf' && output !== 'pdf';
  if (mode.value === 'pdf') return input !== 'pdf' && output === 'pdf';
  return input === 'pdf' && output !== 'pdf';
}

function renderFormatMatrix() {
  const body = $('#formatMatrixBody');
  if (!body) return;
  body.replaceChildren();
  for (const input of MATRIX_INPUTS) {
    const row = document.createElement('tr');
    row.dataset.input = input;
    const heading = document.createElement('th');
    heading.scope = 'row';
    heading.textContent = formatName(input);
    row.appendChild(heading);
    for (const output of MATRIX_OUTPUTS) {
      const status = matrixStatus(input, output);
      const cell = document.createElement('td');
      cell.dataset.input = input;
      cell.dataset.output = output;
      cell.dataset.status = status;
      cell.className = `matrix-${status}${isMatrixCellActive(input, output) ? ' active' : ''}`;
      cell.textContent = matrixSymbol(status);
      const label = `${formatName(input)} → ${formatName(output)}: ${matrixStatusText(output, status)}`;
      cell.setAttribute('aria-label', label);
      cell.title = label;
      row.appendChild(cell);
    }
    body.appendChild(row);
  }
}

function updateEncoderSupportMessage() {
  const note = $('#encoderSupport');
  if (!note) return;
  const keys = ['webp', 'avif'];
  const checking = keys.some(key => encoderSupport[key] === null);
  const unsupported = keys.filter(key => encoderSupport[key] === false);
  note.classList.toggle('is-checking', checking);
  note.classList.toggle('is-warning', !checking && unsupported.length > 0);
  if (checking) note.textContent = t('cv.encoderChecking');
  else if (unsupported.length) {
    note.textContent = t('cv.encoderUnsupported', { formats: unsupported.map(formatName).join(', ') });
  } else note.textContent = t('cv.encoderSupported');
}

function updateEncoderOptionLabels() {
  for (const key of ['webp', 'avif']) {
    const option = [...format.options].find(item => item.value === key);
    if (!option) continue;
    if (!option.dataset.baseLabel) option.dataset.baseLabel = option.textContent;
    option.textContent = encoderSupport[key] === false
      ? `${option.dataset.baseLabel} (${t('cv.encoderUnavailableShort')})`
      : option.dataset.baseLabel;
  }
}

function refreshFormatSupportUI() {
  updateEncoderSupportMessage();
  updateEncoderOptionLabels();
  renderFormatMatrix();
}

function probeEncoder(mime) {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (supported) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(supported);
    };
    const timer = setTimeout(() => finish(false), 2000);
    try {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 1;
      const context = canvas.getContext('2d');
      if (context) { context.fillStyle = '#fff'; context.fillRect(0, 0, 1, 1); }
      canvas.toBlob(blob => finish(Boolean(blob && blob.type === mime)), mime, 0.8);
    } catch { finish(false); }
  });
}

async function detectEncoderSupport() {
  const [webp, avif] = await Promise.all([probeEncoder(MIME.webp), probeEncoder(MIME.avif)]);
  encoderSupport.webp = webp;
  encoderSupport.avif = avif;
  refreshFormatSupportUI();
}

function updateControls() {
  const isRaster = mode.value === 'raster';
  const isPdf = mode.value === 'pdf';
  qualityWrap.classList.toggle('hidden', format.value === 'png');
  pdfScaleWrap?.classList.toggle('hidden', !isRaster);
  if (pdfScale) pdfScale.disabled = processing || !isRaster;
  fileInput.accept = isRaster ? 'application/pdf,.pdf' : 'image/png,image/jpeg,image/webp,image/avif';
  fileInput.setAttribute('aria-label', t('cv.fileLabel'));
  dropzone.setAttribute('aria-label', t('cv.chooseFiles'));
  const hint = document.querySelector('#dropzone .sub');
  if (hint) hint.textContent = t(isRaster ? 'cv.dropHintPdf' : 'cv.dropHintImages');
  $('#pdfPrivacy').classList.toggle('hidden', !isRaster);
  $('#pdfPageSelection')?.classList.toggle('hidden', !isRaster || selectedFiles.length === 0);
  if (!processing) {
    const noPages = isRaster && pdfPageSessions.some(pageSelectionBlocked);
    convertButton.disabled = selectedFiles.length === 0 || noPages;
    clearButton.disabled = selectedFiles.length === 0;
    mode.disabled = false;
    format.disabled = isPdf;
    fileInput.disabled = false;
  }
  setPdfPageSelectionDisabled(processing || !isRaster);
  if (isPdf) format.value = 'jpeg';
  refreshFormatSupportUI();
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
  cancelRocketProgress();
  selectedFiles = incoming;
  clearResults();
  fileSummary.textContent = t('cv.filesSelected', { count: selectedFiles.length });
  statusLine.textContent = t('status.idle');
  resetProgress();
  updateControls();
  void refreshPdfPageSelection();
}

function clearSelection() {
  if (processing) return;
  cancelRocketProgress();
  clearPdfPageSessions();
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

function isPdfFile(file) {
  return file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
}

function pageSessionFor(file) {
  return pdfPageSessions.find(session => session.file === file);
}

function pageSelectionBlocked(session) {
  return session.loaded && (session.invalid || session.selected.size === 0);
}

function setPdfPageSelectionDisabled(disabled) {
  for (const session of pdfPageSessions) {
    const enabled = session.loaded && !disabled;
    session.rangeInput.disabled = !enabled;
    session.allButton.disabled = !enabled;
    session.noneButton.disabled = !enabled;
    for (const input of session.grid.querySelectorAll('input[type="checkbox"]')) input.disabled = !enabled;
  }
}

function syncPageSession(session) {
  session.rangeInput.value = formatPageRange([...session.selected]);
  session.rangeInput.removeAttribute('aria-invalid');
  for (const input of session.grid.querySelectorAll('input[type="checkbox"]')) {
    input.checked = session.selected.has(Number(input.value));
  }
  session.status.textContent = session.notice
    ? t(session.notice, { total: session.numPages })
    : t('cv.pagesSelected', { count: session.selected.size, total: session.numPages });
}

function setPageSessionPages(session, pages) {
  session.selected = new Set(pages);
  session.invalid = false;
  session.notice = null;
  syncPageSession(session);
  updateControls();
}

function makeElement(tag, className, text) {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text !== undefined) el.textContent = text;
  return el;
}

function createPdfPagePanel(file) {
  const panel = makeElement('div', 'pdf-file-panel');
  const row = makeElement('div', 'ctl-row');
  const title = makeElement('strong', '', file.name);
  const spacer = makeElement('span', 'spacer');
  const allButton = makeElement('button', 'iconbtn', t('cv.pagesAll'));
  const noneButton = makeElement('button', 'iconbtn', t('cv.pagesNone'));
  allButton.type = noneButton.type = 'button';
  allButton.disabled = noneButton.disabled = true;
  row.append(title, spacer, allButton, noneButton);

  const rangeLabel = makeElement('label');
  const rangeText = makeElement('span', '', t('cv.pages'));
  const rangeInput = document.createElement('input');
  rangeInput.type = 'text';
  rangeInput.placeholder = '1-3, 5';
  rangeInput.disabled = true;
  rangeInput.setAttribute('aria-label', `${t('cv.pages')}: ${file.name}`);
  rangeLabel.append(rangeText, rangeInput);

  const grid = makeElement('div', 'pdf-page-grid');
  const status = makeElement('p', 'pdf-page-status', t('cv.pagePreviewLoading'));
  panel.append(row, rangeLabel, grid, status);
  const session = {
    file, panel, rangeInput, grid, status, allButton, noneButton,
    selected: new Set(), numPages: 0, loaded: false, invalid: false,
    notice: null, cancelled: false, destroyRequested: false, task: null, pdf: null,
  };

  allButton.addEventListener('click', () => setPageSessionPages(session, allPageNumbers(session.numPages)));
  noneButton.addEventListener('click', () => setPageSessionPages(session, []));
  rangeInput.addEventListener('change', () => {
    if (!session.loaded || session.cancelled) return;
    const pages = parsePageRange(rangeInput.value, session.numPages);
    if (!pages) {
      session.invalid = true;
      session.notice = 'cv.pageRangeInvalid';
      rangeInput.setAttribute('aria-invalid', 'true');
      status.textContent = t('cv.pageRangeInvalid', { total: session.numPages });
      updateControls();
      return;
    }
    setPageSessionPages(session, pages);
  });
  grid.addEventListener('change', (event) => {
    const input = event.target;
    if (!input.matches?.('input[type="checkbox"]') || !session.loaded || session.cancelled) return;
    const pages = [...grid.querySelectorAll('input[type="checkbox"]:checked')].map(box => Number(box.value));
    setPageSessionPages(session, pages);
  });
  return session;
}

function buildPdfPageGrid(session) {
  session.grid.replaceChildren();
  for (const pageNumber of allPageNumbers(session.numPages)) {
    const card = makeElement('label', 'pdf-page-card');
    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.value = String(pageNumber);
    checkbox.checked = session.selected.has(pageNumber);
    checkbox.setAttribute('aria-label', t('cv.pageName', { page: pageNumber }));
    const caption = makeElement('span', '', t('cv.pageName', { page: pageNumber }));
    const thumb = makeElement('div', 'pdf-page-thumb', t('cv.pagePreviewLoading'));
    thumb.dataset.page = String(pageNumber);
    thumb.setAttribute('role', 'img');
    thumb.setAttribute('aria-label', t('cv.pageName', { page: pageNumber }));
    card.append(checkbox, caption, thumb);
    session.grid.appendChild(card);
  }
}

async function renderPdfThumbnails(session, pdf, token) {
  for (const pageNumber of allPageNumbers(session.numPages)) {
    if (session.cancelled || token !== pdfPageSelectionToken) return;
    const thumb = session.grid.querySelector(`[data-page="${pageNumber}"]`);
    let page;
    try {
      page = await pdf.getPage(pageNumber);
      if (session.cancelled || token !== pdfPageSelectionToken || !thumb?.isConnected) {
        page.cleanup?.();
        return;
      }
      const base = page.getViewport({ scale: 1 });
      const scale = Math.min(1, 160 / Math.max(1, base.width, base.height));
      const viewport = page.getViewport({ scale });
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.ceil(viewport.width));
      canvas.height = Math.max(1, Math.ceil(viewport.height));
      await page.render({ canvas, canvasContext: canvas.getContext('2d'), viewport }).promise;
      if (session.cancelled || token !== pdfPageSelectionToken || !thumb?.isConnected) {
        canvas.width = canvas.height = 0;
        return;
      }
      thumb.replaceChildren(canvas);
    } catch {
      if (!session.cancelled && token === pdfPageSelectionToken && thumb) {
        thumb.textContent = t('cv.pagePreviewUnavailable');
      }
    } finally {
      try { page?.cleanup?.(); } catch {}
    }
  }
}

async function destroyPdfSession(session) {
  if (session.destroyRequested) return;
  session.destroyRequested = true;
  try { await session.task?.destroy(); } catch {}
  try { await session.pdf?.cleanup(); } catch {}
}

function clearPdfPageSessions() {
  pdfPageSelectionToken++;
  for (const session of pdfPageSessions) {
    session.cancelled = true;
    void destroyPdfSession(session);
  }
  pdfPageSessions = [];
  $('#pdfPagePanels')?.replaceChildren();
  $('#pdfPageSelection')?.classList.add('hidden');
}

async function createPdfTask(file, pdfjs) {
  return pdfjs.getDocument({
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
}

async function loadPdfPageSession(file, token) {
  const session = createPdfPagePanel(file);
  pdfPageSessions.push(session);
  $('#pdfPagePanels')?.appendChild(session.panel);
  try {
    const pdfjs = await loadPdfJs();
    if (session.cancelled || token !== pdfPageSelectionToken) return;
    const task = await createPdfTask(file, pdfjs);
    if (session.cancelled || token !== pdfPageSelectionToken) {
      try { await task.destroy(); } catch {}
      return;
    }
    session.task = task;
    const pdf = await task.promise;
    if (session.cancelled || token !== pdfPageSelectionToken) return;
    session.pdf = pdf;
    session.numPages = pdf.numPages;
    if (pdf.numPages > MAX_PDF_PAGES) throw new Error(t('cv.pdfPageLimit'));
    session.selected = new Set(allPageNumbers(session.numPages));
    session.loaded = true;
    buildPdfPageGrid(session);
    syncPageSession(session);
    await renderPdfThumbnails(session, pdf, token);
  } catch {
    if (!session.cancelled && token === pdfPageSelectionToken) {
      session.notice = 'cv.pagePreviewError';
      session.status.textContent = t('cv.pagePreviewError');
    }
  } finally {
    await destroyPdfSession(session);
    session.task = null;
    session.pdf = null;
    if (!session.cancelled && token === pdfPageSelectionToken) {
      setPdfPageSelectionDisabled(processing);
      updateControls();
    }
  }
}

async function refreshPdfPageSelection() {
  clearPdfPageSessions();
  const token = pdfPageSelectionToken;
  const files = mode.value === 'raster' ? selectedFiles.filter(isPdfFile) : [];
  if (!files.length || !$('#pdfPagePanels')) {
    updateControls();
    return;
  }
  $('#pdfPageSelection')?.classList.remove('hidden');
  for (const file of files) {
    if (token !== pdfPageSelectionToken) return;
    await loadPdfPageSession(file, token);
  }
}

async function pdfToImages(file, target, q, pageNumbers = null, requestedScale = 1) {
  const pdfjs = await loadPdfJs();
  const task = await createPdfTask(file, pdfjs);
  let pdf;
  const outputs = [];
  let renderedPixels = 0;
  let outputBytes = 0;
  const stem = safeStem(file.name);
  try {
    pdf = await task.promise;
    if (pdf.numPages > MAX_PDF_PAGES) throw new Error(t('cv.pdfPageLimit'));
    const selectedPages = pageNumbers === null
      ? allPageNumbers(pdf.numPages)
      : normalizePageNumbers(pageNumbers, pdf.numPages);
    if (!selectedPages || !selectedPages.length) throw new Error(t('cv.noPagesSelected'));
    for (let index = 0; index < selectedPages.length; index++) {
      const pageNumber = selectedPages[index];
      const page = await pdf.getPage(pageNumber);
      let canvas;
      try {
        const base = page.getViewport({ scale: 1 });
        const scale = pdfRenderScale(base.width, base.height, requestedScale, MAX_PDF_PAGE_PIXELS);
        const viewport = page.getViewport({ scale });
        const width = Math.max(1, Math.ceil(viewport.width));
        const height = Math.max(1, Math.ceil(viewport.height));
        const pixels = width * height;
        if (renderedPixels + pixels > MAX_PDF_TOTAL_PIXELS) throw new Error(t('cv.pdfPixelLimit'));
        renderedPixels += pixels;
        canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        await page.render({ canvas, canvasContext: canvas.getContext('2d'), viewport }).promise;
        const blob = await blobFromCanvas(canvas, target, q);
        outputBytes += blob.size;
        if (outputBytes > MAX_OUTPUT_BYTES) throw new Error(t('cv.fileTooLarge'));
        const name = `${stem}-${t('cv.pageName', { page: pageNumber })}.${EXT[target]}`;
        outputs.push({ name, blob, mime: target });
        updateProgress(((index + 1) / selectedPages.length) * 100);
      } finally {
        if (canvas) canvas.width = canvas.height = 0;
        try { page.cleanup?.(); } catch {}
      }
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
  setRocketProgress(value);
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
  if (pdfScale) pdfScale.disabled = value || mode.value !== 'raster';
  fileInput.disabled = value;
  clearButton.disabled = value || selectedFiles.length === 0;
  dropzone.setAttribute('aria-disabled', String(value));
  const noPages = mode.value === 'raster' && pdfPageSessions.some(pageSelectionBlocked);
  convertButton.disabled = value || selectedFiles.length === 0 || noPages;
  setPdfPageSelectionDisabled(value || mode.value !== 'raster');
}

async function runConversion() {
  if (processing || !selectedFiles.length) return;
  const files = selectedFiles.slice();
  const totalBytes = files.reduce((sum, file) => sum + file.size, 0);
  if (files.length > MAX_FILES || totalBytes > MAX_TOTAL_INPUT_BYTES) { toast(t(files.length > MAX_FILES ? 'cv.tooManyFiles' : 'cv.fileTooLarge'), 'err'); return; }
  const currentMode = mode.value;
  if (currentMode === 'raster' && files.some(file => {
    const session = pageSessionFor(file);
    return session && pageSelectionBlocked(session);
  })) {
    toast(t('cv.noPagesSelected'), 'err');
    updateControls();
    return;
  }
  const target = currentMode === 'pdf' ? 'image/jpeg' : MIME[format.value];
  const q = Number(quality.value) / 100;
  const requestedScale = currentMode === 'raster' ? Number(pdfScale?.value || 1) : 1;
  const outputs = [];
  let decodedPixels = 0;
  let outputBytes = 0;
  clearResults();
  setBusy(true);
  startRocketProgress();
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
        const session = pageSessionFor(files[i]);
        const pages = session?.loaded ? [...session.selected] : null;
        const converted = await pdfToImages(files[i], target, q, pages, requestedScale);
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
    finishRocketProgress();
  } catch (error) {
    cancelRocketProgress();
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
format.addEventListener('change', () => { cancelRocketProgress(); updateControls(); });
pdfScale?.addEventListener('change', () => { cancelRocketProgress(); clearResults(); });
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
window.addEventListener('pagehide', () => { cancelRocketProgress(); clearPdfPageSessions(); revokeResultUrls(); });

updateControls();
void detectEncoderSupport().catch(() => {
  encoderSupport.webp = false;
  encoderSupport.avif = false;
  refreshFormatSupportUI();
});
