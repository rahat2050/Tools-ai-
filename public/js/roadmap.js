/* Tools AI — roadmap page: theme/lang toggles + i18n sweep */
import { setLang, getLang, t } from './i18n.js';
import * as store from './store.js';

store.loadAll();
store.registerSW();
document.documentElement.dataset.theme = store.getGlobal('theme') === 'dark' ? 'dark' : 'light';
setLang(store.getGlobal('lang') || 'en');

const langBtn = document.getElementById('langBtn');
langBtn.textContent = getLang() === 'bn' ? 'EN' : 'বাং';
langBtn.addEventListener('click', () => {
  store.setGlobal('lang', getLang() === 'bn' ? 'en' : 'bn');
  location.reload();
});
document.getElementById('themeBtn').addEventListener('click', () => {
  const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
  store.setGlobal('theme', next);
  document.documentElement.dataset.theme = next;
});
for (const el of document.querySelectorAll('[data-i18n]')) el.textContent = t(el.dataset.i18n);