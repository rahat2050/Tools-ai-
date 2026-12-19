/**
 * Boot every page in jsdom against a running server and fail on any console error.
 *
 * This is the regression net for the 2026-12 audit: nine tool pages used to throw
 * "schema is not iterable" during boot and two pages were blocked by CSP, while
 * `node --check` happily passed. Requires the dev-only jsdom (`npm i --no-save jsdom`).
 *
 *   PORT=3111 node server.js &   node scripts/check-pages.mjs
 */
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const BASE = process.env.BASE_URL || 'http://127.0.0.1:3111';

let JSDOM;
let VirtualConsole;
try {
  ({ JSDOM, VirtualConsole } = await import('jsdom'));
} catch {
  console.error('jsdom is not installed — run `npm install --no-save jsdom@24` first');
  process.exit(1);
}

const routes = [
  '/',
  '/roadmap.html',
  '/privacy.html',
  '/faq.html',
  '/about.html',
  '/api-docs.html',
  '/404.html',
  ...readdirSync(path.join(ROOT, 'public', 'tools')).filter((f) => f.endsWith('.html')).map((f) => '/tools/' + f),
];

const scriptFor = (route) =>
  route === '/' ? 'dashboard.js'
    : route === '/roadmap.html' ? 'roadmap.js'
      : ['/privacy.html', '/faq.html', '/about.html'].includes(route) ? 'content-page.js'
        : route === '/api-docs.html' ? 'api-docs.js'
          : route.split('/').pop().replace('.html', '.js');

const failures = [];
const nodeFetch = globalThis.fetch;

for (const route of routes) {
  const logs = [];
  const vc = new VirtualConsole();
  vc.on('error', (...a) => logs.push('console.error: ' + a.map(String).join(' ')));
  vc.on('jsdomError', (e) => { if (!/Not implemented|Could not parse CSS/i.test(e.message || '')) logs.push('jsdomError: ' + e.message); });

  const html = await (await nodeFetch(BASE + route)).text();
  const dom = new JSDOM(html.replace(/<script[\s\S]*?<\/script>/g, ''), {
    url: BASE + route, runScripts: 'outside-only', virtualConsole: vc, pretendToBeVisual: true,
  });
  const win = dom.window;
  const set = (k, v) => { try { Object.defineProperty(globalThis, k, { value: v, configurable: true, writable: true }); } catch {} };
  set('window', win); set('document', win.document); set('location', win.location);
  set('localStorage', win.localStorage); set('navigator', win.navigator);
  const envFetch = (u, o) => nodeFetch(typeof u === 'string' && u.startsWith('/') ? BASE + u : String(u), o);
  Object.defineProperty(win, 'fetch', { value: envFetch, configurable: true });
  set('fetch', envFetch);
  for (const k of ['HTMLElement', 'Element', 'Event', 'CustomEvent', 'Blob', 'File', 'Image', 'URL',
                   'MutationObserver', 'HTMLCanvasElement', 'getComputedStyle', 'requestAnimationFrame']) set(k, win[k]);
  win.HTMLCanvasElement.prototype.getContext = function () {
    const canvas = this;
    return new Proxy({ canvas, measureText: () => ({ width: 8 }) },
      { get: (t, k) => (k in t ? t[k] : () => {}), set: (t, k, v) => { t[k] = v; return true; } });
  };
  win.HTMLCanvasElement.prototype.toBlob = function (cb) { setTimeout(() => cb(new win.Blob([new Uint8Array(8)], { type: 'image/png' })), 0); };
  set('createImageBitmap', async () => ({ width: 1200, height: 900, close() {} }));
  win.Element.prototype.scrollIntoView = () => {};
  set('caches', { open: async () => ({ match: async () => undefined, put: async () => {} }), keys: async () => [] });

  try {
    await import('file://' + path.join(ROOT, 'public', 'js', scriptFor(route)) + '?t=' + Date.now());
    await new Promise((r) => setTimeout(r, 1200));
  } catch (err) {
    logs.push('import: ' + err.message);
  }
  await new Promise((r) => setTimeout(r, 400));

  const toast = win.document.getElementById('toasts')?.textContent?.trim();
  if (logs.length || (toast && /failed/i.test(toast))) {
    failures.push({ route, logs, toast });
  }
  win.close();
}

if (failures.length) {
  for (const f of failures) {
    console.error(`FAIL ${f.route}`);
    for (const l of f.logs.slice(0, 4)) console.error('   ', l);
    if (f.toast) console.error('    toast:', f.toast);
  }
  console.error(`${failures.length}/${routes.length} pages failed to boot`);
  process.exit(1);
}
console.log(`PASS ${routes.length} pages boot without console errors`);
