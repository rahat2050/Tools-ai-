/* Shared UI helpers for the tool pages.
   Phase-2 extraction: these were byte-identical copies in all 11 tool files.
   Tool-specific logic (download naming, loadFile validation, boot wiring)
   stays local to each tool. Covered by check-pages boot + check-browser. */
import { t, setLang, getLang } from './i18n.js';
import * as store from './store.js';
import { mountRocketProgress, setRocketProgress } from './rocket-progress.js';

const $ = (sel, root = document) => root.querySelector(sel);
let errorBoundaryInstalled = false;

export function showPageError(key = 'err.unexpected', vars) {
  const main = document.querySelector('main') || document.body;
  let alert = document.getElementById('pageError');
  if (!alert) {
    alert = document.createElement('div');
    alert.id = 'pageError';
    alert.className = 'page-error';
    alert.setAttribute('role', 'alert');
    main.prepend(alert);
  }
  alert.textContent = t(key, vars);
  return alert;
}

export function installErrorBoundary() {
  if (errorBoundaryInstalled || typeof window === 'undefined') return;
  errorBoundaryInstalled = true;
  window.addEventListener('error', (event) => {
    // Ignore resource-load events; only uncaught JavaScript exceptions reach the page boundary.
    if (event.target !== window) return;
    showPageError();
  });
  window.addEventListener('unhandledrejection', () => showPageError());
}

export function toast(msg, kind) {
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

export function setStatus(key, vars) {
  const msg = t(key, vars);
  const el = document.getElementById('statusLine');
  if (el) el.textContent = msg;
  return msg;
}

export function setProgress(pct) {
  const bar = $('#progress > div');
  bar.style.width = Math.max(0, Math.min(100, pct)) + '%';
  const prog = $('#progress');
  prog.setAttribute('aria-valuenow', Math.round(Math.max(0, Math.min(100, pct))));
  prog.setAttribute('aria-label', t('a11y.progress', { pct: Math.round(pct) }));
  setRocketProgress(pct);
}

export function formatBytes(bytes, decimals = 1) {
  if (bytes === 0) return '0 B';
  const k = 1024;
  const dm = decimals < 0 ? 0 : decimals;
  const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(dm)) + ' ' + sizes[i];
}

export function sweepI18n() {
  for (const el of document.querySelectorAll('[data-i18n]')) {
    const key = el.dataset.i18n;
    const text = t(key);
    if (text !== key) el.textContent = text;
  }
  for (const el of document.querySelectorAll('[data-i18n-aria]')) el.setAttribute('aria-label', t(el.dataset.i18nAria));
}

export function bootChrome() {
  mountRocketProgress();
  store.loadAll();
  setLang(store.getGlobal('lang') || 'en');
  installErrorBoundary();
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
