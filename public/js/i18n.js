/* Tools AI — tiny i18n (en / bn).
   Locale strings live in one file per locale: i18n.en.js and i18n.bn.js.
   Keep the key sets identical — check-registry.mjs enforces it in CI. */
import { en } from './i18n.en.js';
import { bn } from './i18n.bn.js';

export const STRINGS = { en, bn };


/* The bn block historically stored a few strings only as `XBn`. Normalise so t('X')
   finds them, instead of silently falling back to English. */
for (const [key, value] of Object.entries(STRINGS.bn)) {
  if (key.endsWith('Bn') && (STRINGS.bn[key.slice(0, -2)] === undefined || !/[\u0980-\u09ff]/.test(STRINGS.bn[key.slice(0, -2)]))) {
    STRINGS.bn[key.slice(0, -2)] = value;
  }
}

export function detectLang() {
  const nav = (globalThis.navigator?.language || 'en').toLowerCase();
  return nav.startsWith('bn') ? 'bn' : 'en';
}

let current = 'en';
export function setLang(l) {
  current = STRINGS[l] ? l : 'en';
  document.documentElement.lang = current;
  for (const el of document.querySelectorAll('[data-i18n-aria]')) el.setAttribute('aria-label', t(el.dataset.i18nAria));
}
export function getLang() {
  return current;
}
export function t(key, vars) {
  let s = (STRINGS[current] && STRINGS[current][key]) || STRINGS.en[key] || key;
  if (vars) for (const k of Object.keys(vars)) s = s.replaceAll(`{${k}}`, vars[k]);
  return s;
}
/* Aliases used by the standalone page scripts (id-photo / upscale). */
export async function loadI18n() {
  const saved = (typeof localStorage !== 'undefined' && localStorage.getItem('toolsai.settings.v1')) || null;
  let lang = null;
  try { lang = saved ? (JSON.parse(saved).global?.lang || JSON.parse(saved).lang) : null; } catch {}
  setLang(lang || detectLang());
  if (typeof document !== 'undefined') {
    document.documentElement.lang = current;
    for (const el of document.querySelectorAll('[data-i18n]')) el.textContent = t(el.dataset.i18n);
  }
  return current;
}
export function setTheme(theme) {
  if (typeof document !== 'undefined') document.documentElement.dataset.theme = theme === 'dark' ? 'dark' : 'light';
}

/** Pick the localized field of an object: obj.name vs obj.nameBn */
export function pick(obj, field) {
  const bn = obj[field + 'Bn'];
  if (current === 'bn' && bn) return bn;
  return obj[field];
}