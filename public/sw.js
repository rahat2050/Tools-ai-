/* Tools AI service worker — offline app shell + runtime caching of heavy assets.
   The model itself lives in the Cache API bucket 'toolsai-model-v1' managed by the app;
   here we cache-first the raw runtime binaries so repeat visits are instant even offline. */
const SHELL_CACHE = 'toolsai-shell-v3';
const RUNTIME_CACHE = 'toolsai-runtime-v3';
const SHELL = [
  '/',
  '/index.html',
  '/roadmap.html',
  '/css/app.css',
  '/vendor/ort.wasm.bundle.min.mjs',
  '/js/adjust.js',
  '/js/batch.js',
  '/js/border.js',
  '/js/compress.js',
  '/js/controls.js',
  '/js/crop.js',
  '/js/dashboard.js',
  '/js/face-blur.js',
  '/js/filter.js',
  '/js/grayscale.js',
  '/js/i18n.js',
  '/js/metadata.js',
  '/js/remove-bg.js',
  '/js/resize.js',
  '/js/roadmap.js',
  '/js/rotate.js',
  '/js/store.js',
  '/js/text-overlay.js',
  '/js/upscale.js',
  '/js/id-photo.js',
  '/js/tool-common.js',
  '/js/zip.js',
  '/tools/adjust.html',
  '/tools/border.html',
  '/tools/compress.html',
  '/tools/crop.html',
  '/tools/face-blur.html',
  '/tools/filter.html',
  '/tools/grayscale.html',
  '/tools/id-photo.html',
  '/tools/metadata.html',
  '/tools/remove-bg.html',
  '/tools/resize.html',
  '/tools/rotate.html',
  '/tools/text-overlay.html',
  '/tools/upscale.html',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(SHELL_CACHE)
      .then((c) => c.addAll(SHELL))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keep = new Set([SHELL_CACHE, RUNTIME_CACHE, 'toolsai-model-v1']);
      for (const key of await caches.keys()) {
        if (!keep.has(key)) await caches.delete(key);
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
        if (res.ok) cache.put(req, res.clone());
        return res;
      })()
    );
    return;
  }

  // app shell: network-first, cache fallback (offline)
  if (req.mode === 'navigate' || url.pathname.endsWith('.html') || url.pathname.startsWith('/js/') || url.pathname.startsWith('/css/')) {
    event.respondWith(
      (async () => {
        try {
          const res = await fetch(req);
          const cache = await caches.open(SHELL_CACHE);
          cache.put(req, res.clone());
          return res;
        } catch {
          const cache = await caches.open(SHELL_CACHE);
          const hit = await cache.match(req, { ignoreSearch: true });
          if (hit) return hit;
          const idx = await cache.match('/index.html');
          return idx || Response.error();
        }
      })()
    );
  }
});
