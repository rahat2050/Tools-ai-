# Tools AI

Private-first image tools served by a **zero-dependency Node server**. The dashboard starts with five task-based shortcuts before the full tool catalog. The registry contains 15 tools: 14 available tools — background removal (quantized **ISNet-small**), ID photos, **ESPCN 2×/4× upscaling (2× downsamples the x4 result)**, compressor, grayscale, rotate/flip, resize, crop, colour adjust, filters, text overlay, border/frame, metadata reader and image/PDF conversion — plus Face/Plate Blur, which remains **planned and disabled** behind a detector-quality gate. Eleven tools process image files entirely in the browser; Remove BG can use local WASM or consented server inference, while ID Photo and Upscaler use consented server inference.

Inference runs **in your browser** when the environment allows it (cross-origin isolated), and **on
the server** through the same verified model when it does not. For background removal you can choose the mode; Auto may fall back to the server. Before the first server image upload in a tab, the app asks for consent. Alpha matting requires explicit Server mode; it is not implemented in local WASM mode.

```
node server.js            # http://localhost:3000
```

Requires Node ≥ 18. No npm install — the server has zero dependencies. Test harnesses use optional development-only dependencies, not required by the server. Install jsdom for `npm test` and `npm run check:pages`; see Checks for real Chromium tests.

## What you control

| Level | Controls |
|-------|----------|
| Global | language (EN/বাংলা), theme, telemetry opt-in, model caching on/off + cache clear, settings export/import/reset, local account + encrypted settings backup (temporarily disabled pending security review; regular settings export is unencrypted) |
| Per tool | enable/disable the tool; every parameter via a schema-driven drawer; favorites; search |
| Per run | run mode (auto / local WASM / server API), WASM threads, threshold, edge feather, alpha gamma, decontamination, alpha matting (Server mode only), background, export format + quality, output size cap, mask presets |
| Batch | queue up to 12 images, sequential processing, per-item status, one-click ZIP download (browser) or one ZIP from the API |
| API | see the endpoint table below |

See `/privacy.html` for a bilingual technical summary of local/server processing, browser storage, logs and disabled features. It is not a substitute for the deployment operator’s legal privacy notice. Settings live in `localStorage` only. ID Photo and Upscaler send images to the server and ask for explicit consent before upload. The Face/Plate Blur prototype is quality-gated, so its page does not accept or upload images. Background Remover sends an image when server mode or server fallback is used. Client-side tools process images in the browser.

## Layout

```
server.js                zero-dependency HTTP server: static app, model assembly, inference + plugin API
inference-admission.js    request admission, timeout and cancellation lifecycle
config/tools.json        tool registry + settings schema + presets (single source of truth)
public/                  static web app (dashboard, roadmap, privacy, FAQ, About, API docs, 15 tool pages, 404, manifest, service worker)
public/js/*.js           one module per tool + shared i18n / store / controls / batch / zip / result handoff / history / job center
public/vendor/           onnxruntime-web 1.31.1 browser bundle (wasm EP)
public/sw.js             PWA service worker: offline shell + runtime-binary cache

Every tool page also uses the shared result handoff UI. After a Run/Apply action,
processing is shown in a compact status dock; when output is ready the page smoothly
reveals and scrolls to the result, highlights it briefly, and offers View result and
Download actions. The dock is keyboard-accessible, localized (EN/বাংলা), and honours
prefers-reduced-motion. Batch and metadata completion use the same handoff. A compact
Upload → Customize → Result strip keeps the next step obvious, and the dashboard shows
private, browser-only Recent work cards with small thumbnails (never the original files).
The shared Job Center also keeps active progress, batch item counts, completed runs,
partial failures, interrupted work, and dismiss/reopen state in a local status list;
only job metadata is stored in `localStorage`, never image files or output blobs.
The registry includes the browser-only Image Converter (image formats and image/PDF workflows); files are processed locally in the browser.
Mobile tool actions use touch-sized controls, compact upload areas, responsive view tabs,
and a single-column fallback on narrow screens without changing tool processing behavior.
Image decoding requests embedded EXIF orientation through one shared helper, with a
compatibility fallback for older browsers.

v1/                      versioned assets: ISNet parts, ESPCN, YuNet face/plate detectors, ORT WASM, manifest and model licenses
vendor/                  onnxruntime-web node entry + ort-common used by the server-side engine
scripts/                 smoke test, registry invariants, page-boot harness
docs/AUDIT-PLAN-BN-2026-12-16.md  current 22-page inventory and two-phase plan
docs/PHASE-2-RELEASE-NOTES-BN.md bilingual Phase 2 scope and benchmark notes
docs/DEPLOYMENT-QA-BN.md deployment + manual QA checklist
docs/AUDIT.md            historical audit; findings are not automatically current
docs/IMPROVEMENTS.md     the service improvement roadmap
docs/PRIVACY-MODEL-VALIDATION.md  Face / Plate Blur provenance, fixture results and release gate
```

## API

| Method | Path | Body / query | Returns |
|--------|------|--------------|---------|
| GET | `/api/health` | — | service, version, engine, model-cache and request stats |
| GET | `/api/tools` | — | tool registry (config/tools.json + registered plugins) |
| GET | `/v1/isnet-small.onnx` | — | 3-part model assembled + sha256-verified (42 MB) |
| GET | `/v1/espcn_x4.onnx` | — | ESPCN ×4 super-resolution model (274 KB) |
| GET | `/v1/yunet.onnx`, `/v1/lpd_yunet.onnx` | — | checksum-verified prototype detector assets; provenance/licensing and validation notes in `v1/MODEL-LICENSES.md` and `docs/PRIVACY-MODEL-VALIDATION.md` |
| POST | `/api/infer/remove-bg?w=&h=` | raw RGBA bytes, `image/png`, or JSON `{"url"}` | uint16 mask (dimensions in `X-Mask-Width/Height`; normally 1024×1024, native dimensions for tiled images), or PNG with matting/decontamination |
| POST | `/api/infer/upscale?scale=2\|4` | `image/png` or JSON `{"url"}`; `scale` defaults to 4 | PNG upscaled 2× or 4× (`X-Upscale-Width/Height` headers); 2× is downsampled x4 output |
| POST | `/api/infer/face-blur?w=&h=&faces=&plates=&blur=` | raw RGBA bytes or `image/png`; validation route only while the registry page is quality-gated | PNG with detector counts in `X-Blur-*` headers; no-store response |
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

Server inference is serialized through a queue and rate-limited by connecting socket IP. By default the server accepts at most **16 MP** per image, one in-flight inference request, a 16 MP cumulative successful-output budget per server batch, a 60-second upload deadline and a 180-second per-inference deadline. `TOOLS_AI_MAX_IMAGE_PIXELS` can raise the cap (maximum 160 MP), `TOOLS_AI_MAX_INFER_REQUESTS` sets admission slots (maximum 8), `TOOLS_AI_MAX_BATCH_PIXELS` sets the cumulative server-batch output budget (maximum 160 MP), `TOOLS_AI_UPLOAD_TIMEOUT_MS` sets the upload deadline (100–300000 ms), `TOOLS_AI_INFER_TIMEOUT_MS` sets the inference deadline (100–1800000 ms), and `TOOLS_AI_FETCH_TIMEOUT_MS` sets the complete URL-fetch deadline including DNS and redirects (100–300000 ms, default 15000). Batch items exceeding the remaining output budget are reported in `errors.json`; this budget does not replace the per-image limit or prevent the current image from being decoded first. Raise limits only after capacity testing: a 40.02 MP synthetic-image run with real ONNX inference used about 1.74 GiB peak RSS in this environment; 160 MP has not been validated. Tiled masks are returned at native size. Matting on tiled images is rejected with 422. An in-flight ONNX call itself cannot be forcibly cancelled; on timeout or disconnect its admission slot remains occupied until the work actually settles. Upscale and tiled/batch inference check cancellation between tiles/items. A disconnect aborts an active upstream HTTP request; an operating-system DNS lookup already started may still run in the background even after the request stops waiting. The fetch-by-URL path blocks private/reserved addresses, pins the validated DNS address for each request, and re-checks every redirect. Never set `TOOLS_AI_ALLOW_PRIVATE_FETCH=1` in production. The built-in image decoders are not independently security-audited; PNG CRCs are not checked and JPEG decoding is deliberately limited. Deploy behind appropriate resource limits and a trusted proxy, not as a substitute for an independent security review.

## Checks

```bash
node scripts/smoke.mjs          # model sha256 + real inference (PASS/FAIL)
node scripts/check-registry.mjs # registry, i18n and ES-module invariants
PORT=3111 node server.js &      # then:
npm install --no-save jsdom@24 && npm test && npm run check:pages
# Optional real Chromium tests (test-only dependencies; server must be running):
npm install --no-save playwright-core@1.49.1 @sparticuz/chromium@131.0.1 @axe-core/playwright@4.10.2
npm run test:browser
npm run check:openapi                 # validate API reference structure and privacy gates
npm run benchmark:editor               # optional browser decode/draw/encode timing sample (server required)
node scripts/stress-tiles.mjs          # synthetic 40 MP tile combiner
node scripts/stress-tiles.mjs --onnx   # resource-intensive: 40 MP, real model
```

CI runs registry, Node smoke, jsdom regressions, and real Chromium pixel/accessibility/offline checks on every push. Automated accessibility tests do not establish WCAG compliance or replace assistive-technology testing.

## Model & runtime facts (verified by smoke test)

- Browser model downloads and cached copies are checked against the pinned SHA-256 before inference. This detects mismatched/corrupt files, not compromise of the application or server.
- `input`: float32 NCHW `[1,3,1024,1024]`, normalized to `[0,1]` (`v/255`)
- `output`: float32 `[1,1,1024,1024]`, sigmoid already applied — values in `[0,1]`
- Model is quantized (QDQ) ISNet-small; sha256 `7001d607…55c803a`, assembled from `v1/isnet-small.part0{0,1,2}`
- ORT runtime files in `v1/` are byte-identical to `onnxruntime-web@1.31.1` npm dist (sha256-checked)
- Threaded WASM build needs cross-origin isolation; the server ships COOP/COEP and the Node engine as fallback

## Roadmap

See `docs/IMPROVEMENTS.md` (canonical) and `/roadmap.html` (live page). The audit that produced the
current fix list is in `docs/AUDIT.md`.

**Plugin security:** Registration and deletion are disabled unless `TOOLS_AI_ADMIN_KEY` (or `ADMIN_KEY`) is set. Send the key in `x-admin-key` or a Bearer authorization header over HTTPS. Rate limits use the connecting socket address and ignore forwarded IP headers; behind a reverse proxy all clients therefore share a bucket. Configure rate limiting at the trusted proxy for per-client limits.

**Search indexing:** Set `PUBLIC_ORIGIN` to the canonical deployed origin (for example `https://your-domain.tld`) to enable the generated sitemap and its robots.txt link. Without it, robots.txt omits the link and `/sitemap.xml` returns 503 rather than advertising a placeholder domain. The server does not trust request Host headers for sitemap URLs.

**Upscale:** The bundled fixed-size luminance model is run in overlapping tiles, preserving the capped input aspect ratio and alpha. Colour is reconstructed from the original input; it is not an RGB super-resolution model. Very small text and tile seams should be checked visually before production use.
