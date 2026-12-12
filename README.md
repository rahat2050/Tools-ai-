# Tools AI

Private-first image tools served by a **zero-dependency Node server**. Fourteen tools — background
removal (quantized **ISNet-small**), ID photos, **ESPCN 4× upscaling**, compressor, grayscale,
rotate/flip, resize, crop, colour adjust, filters, text overlay, border/frame, metadata reader and a
face/plate blurer that needs its detector model — plus ten of them run **entirely in the browser**.

Inference runs **in your browser** when the environment allows it (cross-origin isolated), and **on
the server** through the same verified model when it does not. You choose which side runs it.

```
node server.js            # http://localhost:3000
```

Requires Node ≥ 18. No npm install — the server has zero dependencies. (`jsdom` is only used by the
optional `npm run check:pages` harness.)

## What you control

| Level | Controls |
|-------|----------|
| Global | language (EN/বাংলা), theme, telemetry opt-in, model caching on/off + cache clear, settings export/import/reset, local account + encrypted settings backup |
| Per tool | enable/disable the tool; every parameter via a schema-driven drawer; favorites; search |
| Per run | run mode (auto / local WASM / server API), WASM threads, threshold, edge feather, alpha gamma, decontamination, alpha matting, background, export format + quality, output size cap, mask presets |
| Batch | queue up to 12 images, sequential processing, per-item status, one-click ZIP download (browser) or one ZIP from the API |
| API | see the endpoint table below |

Settings live in `localStorage` only. Nothing is uploaded unless you pick Server mode or register a plugin.

## Layout

```
server.js                zero-dependency HTTP server: static app, model assembly, inference + plugin API
config/tools.json        tool registry + settings schema + presets (single source of truth)
public/                  static web app (dashboard, 14 tool pages, roadmap, manifest, service worker)
public/js/*.js           one module per tool + shared i18n / store / controls / batch / zip
public/vendor/           onnxruntime-web 1.31.1 browser bundle (wasm EP)
public/sw.js             PWA service worker: offline shell + runtime-binary cache
v1/                      versioned assets: isnet-small.onnx split in 3 parts, espcn_x4.onnx, ORT WASM, manifest.json
vendor/                  onnxruntime-web node entry + ort-common used by the server-side engine
scripts/                 smoke test, registry invariants, page-boot harness
docs/AUDIT.md            2026-12 full site audit (every duplicate, gap and bug found)
docs/IMPROVEMENTS.md     the service improvement roadmap
```

## API

| Method | Path | Body / query | Returns |
|--------|------|--------------|---------|
| GET | `/api/health` | — | service, version, engine, model-cache and request stats |
| GET | `/api/tools` | — | tool registry (config/tools.json + registered plugins) |
| GET | `/v1/isnet-small.onnx` | — | 3-part model assembled + sha256-verified (42 MB) |
| GET | `/v1/espcn_x4.onnx` | — | ESPCN ×4 super-resolution model (274 KB) |
| POST | `/api/infer/remove-bg?w=&h=` | raw RGBA bytes, `image/png`, or JSON `{"url"}` | uint16 mask `1024×1024` (value/65535 = foreground probability) |
| POST | `/api/infer/upscale` | `image/png` or JSON `{"url"}` | PNG upscaled 4× (`X-Upscale-Width/Height` headers) |
| POST | `/api/infer/remove-bg/batch` | JSON `{"items":[{"url"\|"png"}]}` | ZIP of RGBA PNG cutouts + `errors.json` |
| POST | `/api/fetch-image` | JSON `{"url"}` | image bytes (SSRF-guarded) |
| GET/POST/DELETE | `/api/plugins`, `/api/plugins/register`, `/api/plugins/<id>` | plugin definition | plugin registry (persisted in `.cache/plugins.json`) |
| POST | `/api/infer/plugin/<id>` | image body | runs a registered plugin on ISNet-small |

Example (client decodes+stretches to 1024², server runs the model):

```js
const rgba = /* Uint8ClampedArray 1024*1024*4 */;
const res = await fetch('/api/infer/remove-bg?w=1024&h=1024', { method: 'POST', body: rgba });
const u16 = new Uint16Array(await res.arrayBuffer());   // mask[i]/65535
```

Server inference is serialized through a queue, capped at 40 MP single-pass / 160 MP tiled, and
rate-limited per IP. The fetch-by-URL path blocks private/reserved addresses (SSRF guard) and
re-checks every redirect.

## Checks

```bash
node scripts/smoke.mjs          # model sha256 + real inference (PASS/FAIL)
node scripts/check-registry.mjs # registry, i18n and ES-module invariants
PORT=3111 node server.js &      # then:
npm install --no-save jsdom@24 && node scripts/check-pages.mjs   # boots all 16 pages, fails on any console error
```

CI runs all three categories on every push.

## Model & runtime facts (verified by smoke test)

- `input`: float32 NCHW `[1,3,1024,1024]`, normalized to `[0,1]` (`v/255`)
- `output`: float32 `[1,1,1024,1024]`, sigmoid already applied — values in `[0,1]`
- Model is quantized (QDQ) ISNet-small; sha256 `7001d607…55c803a`, assembled from `v1/isnet-small.part0{0,1,2}`
- ORT runtime files in `v1/` are byte-identical to `onnxruntime-web@1.31.1` npm dist (sha256-checked)
- Threaded WASM build needs cross-origin isolation; the server ships COOP/COEP and the Node engine as fallback

## Roadmap

See `docs/IMPROVEMENTS.md` (canonical) and `/roadmap.html` (live page). The audit that produced the
current fix list is in `docs/AUDIT.md`.
