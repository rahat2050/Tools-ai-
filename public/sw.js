/* Tools AI service worker — offline shell plus cache-first local runtime assets. */
const SHELL_VERSION = 'v37';
const SHELL_CACHE = 'toolsai-shell-' + SHELL_VERSION;
const RUNTIME_CACHE = 'toolsai-runtime-v1';
const SHELL = [
  '/', '/index.html', '/roadmap.html', '/privacy.html', '/faq.html', '/about.html', '/api-docs.html', '/404.html', '/openapi.json',
  '/css/app.css', '/css/roadmap.css', '/css/privacy.css', '/css/content-pages.css', '/css/quick-tasks.css', '/css/result-focus.css',
  '/js/i18n.js', '/js/i18n.en.js', '/js/i18n.bn.js', '/js/ui.js', '/js/rocket-progress.js', '/js/404.js',
  '/js/store.js', '/js/history.js', '/js/job-center.js', '/js/result-focus.js',
  '/js/server-consent.js', '/js/image-input.js', '/js/controls.js', '/js/batch.js', '/js/zip.js', '/js/tool-page.js',
  '/js/dashboard.js', '/js/roadmap.js', '/js/privacy.js', '/js/content-page.js', '/js/api-docs.js', '/js/roadmap-data.en.js', '/js/roadmap-data.bn.js', '/js/remove-bg.js',
  '/js/compress.js', '/js/grayscale.js', '/js/rotate.js', '/js/resize.js', '/js/crop.js',
  '/js/adjust.js', '/js/border-canvas.js', '/js/filter.js', '/js/text-overlay.js', '/js/border.js', '/js/metadata.js', '/js/metadata-parser.js',
  '/js/face-blur.js', '/js/id-photo.js', '/js/upscale.js', '/js/convert.js', '/js/pdf-writer.js', '/js/pdf-page-utils.js', '/js/settings-history.js',
  '/tools/remove-bg.html', '/tools/id-photo.html', '/tools/upscale.html', '/tools/face-blur.html', '/tools/convert.html',
  '/tools/compress.html', '/tools/grayscale.html', '/tools/rotate.html', '/tools/resize.html',
  '/tools/crop.html', '/tools/adjust.html', '/tools/filter.html', '/tools/text-overlay.html',
  '/tools/border.html', '/tools/metadata.html',
  '/vendor/ort.wasm.bundle.min.mjs',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(SHELL_CACHE)
      // one flaky asset must not abort the whole install, so add them individually
      .then((c) => Promise.all(SHELL.map((url) => c.add(url).catch(() => null))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keep = new Set([SHELL_CACHE, RUNTIME_CACHE, 'toolsai-model-v1']);
      for (const key of await caches.keys()) {
        if (key.startsWith('toolsai-') && !keep.has(key)) await caches.delete(key);
      }
      await self.clients.claim();
    })()
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;

  // heavy runtime binaries: cache-first.
  // NOTE: the assembled model (/v1/isnet-small.onnx) is deliberately excluded —
  // the app owns it in 'toolsai-model-v1' with progress UI; caching it here too would double storage.
  const isRuntimeBinary =
    url.pathname.startsWith('/vendor/') || (url.pathname.startsWith('/v1/') && /\.(wasm|mjs)$/.test(url.pathname));
  if (isRuntimeBinary) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(RUNTIME_CACHE);
        const hit = await cache.match(req);
        if (hit) return hit;
        const res = await fetch(req);
        if (res.ok && res.status === 200) cache.put(req, res.clone());
        return res;
      })()
    );
    return;
  }

  // app shell: network-first, cache fallback (offline)
  if (req.mode === 'navigate' || url.pathname.endsWith('.html') || url.pathname.startsWith('/js/') || url.pathname.startsWith('/css/') || url.pathname === '/openapi.json') {
    event.respondWith(
      (async () => {
        try {
          const res = await fetch(req);
          const cache = await caches.open(SHELL_CACHE);
          if (res.ok && res.status === 200) await cache.put(req, res.clone());
          return res;
        } catch {
          const cache = await caches.open(SHELL_CACHE);
          const hit = await cache.match(req);
          if (hit) return hit;
          return Response.error();
        }
      })()
    );
  }
});