/* Tools AI — shared tool-page helpers */
import { t } from './i18n.js';

export function $(sel, root = document) { return root.querySelector(sel); }

export function toast(msg, kind) {
  const box = $('#toasts');
  if (!box) return;
  const el = document.createElement('div');
  el.className = kind ? 'toast ' + kind : 'toast';
  el.textContent = msg;
  el.setAttribute('role', 'alert');
  el.setAttribute('aria-live', 'polite');
  box.appendChild(el);
  setTimeout(() => el.remove(), 3600);
}

export function setStatus(key, vars) {
  setStatusText(t(key, vars));
}

export function setStatusText(text) {
  const el = $('#statusLine');
  if (el) el.textContent = String(text ?? '');
}

export function setProgress(pct, labelKey = 'a11y.progress') {
  const bar = $('#progress > div');
  if (bar) bar.style.width = Math.max(0, Math.min(100, pct)) + '%';
  const prog = $('#progress');
  if (prog) {
    prog.setAttribute('aria-valuenow', Math.round(Math.max(0, Math.min(100, pct))));
    prog.setAttribute('aria-label', t(labelKey, { pct: Math.round(pct) }));
  }
}

export function formatBytes(bytes, decimals = 1) {
  if (!bytes || bytes === 0) return '0 B';
  const k = 1024;
  const dm = decimals < 0 ? 0 : decimals;
  const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(dm)) + ' ' + sizes[i];
}

export function canvasToBlob(canvas, mime, quality) {
  return new Promise((resolve, reject) => {
    if (!canvas || typeof canvas.toBlob !== 'function') {
      reject(new TypeError('Canvas export is not supported.'));
      return;
    }
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error(t('common.exportFail')));
    }, mime, quality);
  });
}

export function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  // Let the browser begin the download before revoking the temporary URL.
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

export async function copyBlobToClipboard(blob, okMsg, failMsg) {
  try {
    await navigator.clipboard.write([new ClipboardItem({ [blob.type || 'image/png']: blob })]);
    toast(okMsg || t('common.copied'), 'ok');
    return true;
  } catch (e) {
    toast((failMsg || t('common.copyFail')) + ': ' + (e?.message || e), 'err');
    return false;
  }
}

export async function copyTextToClipboard(text, okMsg, failMsg) {
  try {
    await navigator.clipboard.writeText(String(text));
    toast(okMsg || t('common.copied'), 'ok');
    return true;
  } catch (e) {
    toast((failMsg || t('common.copyFail')) + ': ' + (e?.message || e), 'err');
    return false;
  }
}
