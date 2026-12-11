# Tools AI — service improvement list

Canonical list of what to improve in the service. The live version lives at `/roadmap.html`.
Status legend: ✅ shipped · 🚧 in progress / next · ⏳ later.

## v0.2.0 — shipped (this release)

| # | Area | Improvement | Why it matters |
|---|------|-------------|----------------|
| 1 | reliability | ✅ Hybrid inference: local WASM when the browser is cross-origin isolated, server API otherwise | Tool works in every browser context, including framed previews that block `SharedArrayBuffer` |
| 2 | api | ✅ Public endpoint `POST /api/infer/remove-bg` (raw RGBA in → uint16 mask out) | Headless/batch usage without a browser |
| 3 | performance | ✅ Browser model cache (Cache API) + sha256-verified 3-part model assembly served as one file | 42 MB model downloads once; repeat visits instant; tamper-proof |
| 4 | control | ✅ Per-tool enable/disable switch + schema-driven settings drawer on the dashboard | Users decide which tools exist for them and how parameters behave |
| 5 | control | ✅ Live mask controls: threshold, edge feather, alpha gamma, presets, run-mode + thread selectors | Quality tuning without re-running inference |
| 6 | control | ✅ Settings export/import (JSON), global reset, model-cache clear | Configuration is portable and disposable |
| 7 | ux | ✅ English/বাংলা i18n, light/dark theme, drag-drop + clipboard paste, compare slider, keyboard shortcuts | Faster input loop, native-feeling UI |
| 8 | config | ✅ Tool registry in `config/tools.json`; dashboard/settings/docs derive from it | Adding or retiring a tool is a config change |
| 9 | security | ✅ COOP/COEP headers (required by threaded WASM), strict CSP, nosniff, path-traversal guards, zero npm dependencies | Small attack surface; no supply chain to poison |
| 10 | reliability | ✅ `/api/health` + request/inference counters + structured logs | Observability without a metrics stack |

## v0.3.0 — shipped

| # | Area | Improvement | Why it matters |
|---|------|-------------|----------------|
| 11 | features | ✅ Batch mode: queue up to 12 images, sequential inference, per-item status, one-click ZIP export | Product-photo workflows without one upload per image |
| 12 | quality | ✅ Edge decontamination: background-colour fringe removed from semi-transparent edge pixels | Cuts no longer carry a halo of the old background |
| 13 | api | ✅ Server accepts `image/png` directly (pure-JS PNG decoder: 8/16-bit, non-interlaced, color types 0/2/3/6) | API users upload files, not decoded pixel buffers |
| 14 | reliability | ✅ PWA: service worker precaches app shell + runtime binaries; offline after first visit | Flaky networks stop blocking work |
| 15 | devex | ✅ CI: GitHub Actions runs syntax checks + model/inference smoke test on every push | Regressions fail the build before release |

## v0.4 — in progress / next

| # | Area | Improvement | Why it matters |
|---|------|-------------|----------------|
| 16 | features | ✅ Second model: 2×/4× ESPCN upscaler on the same runtime → "Image Upscaler" goes live | Reuses ORT plumbing; first planned registry tool |
| 17 | quality | ✅ Alpha matting for fine hair strands (guided filter refinement) | Decontamination shipped; matting refines hair/fur edges via guided filter |
| 18 | api | ✅ Fetch-by-URL input for the inference API (with SSRF guards) | `POST /api/infer/remove-bg` and `/api/infer/upscale` both accept JSON `{"url": "https://…"}` via `fetchImageBytes()` |
| 19 | performance | ⏳ WebGPU execution provider when available (jsep WASM build) | Requires client-side GPU hardware — not feasible in server-side sandbox; falls back to WASM |
| 20 | features | ✅ Server-side batch: multi-image ZIP endpoint for headless pipelines | `POST /api/infer/remove-bg/batch` returns ZIP of RGBA PNG cutouts |

## v0.4+ — later

| # | Area | Improvement | Why it matters |
|---|------|-------------|----------------|
| 21 | features | ✅ ID Photo Maker (uses Background Remover cutout + plain background compositing) | Passport/ID ratios on plain background, print-sheet layout. |
| 21b | features | ✅ Face / Plate Blur (beta; model setup required) | Tool page + API are shipped. Detection runs when `yunet.onnx` is placed in `/v1/`; the model is not bundled. |
| 22 | performance | ✅ Tiled/streaming inference above 40 MP | Images up to 160 MP processed in overlapping 2048×2048 tiles with blended seams. |
| 23 | platform | ✅ Accounts with encrypted settings sync | Sign up/sign in with PBKDF2 + AES-GCM. Settings export/import as encrypted backup blob for cross-device sync. Metered hosting deferred. |
| 24 | platform | ✅ Plugin SDK for third-party tools on the verified runtime | `POST /api/plugins/register`, `GET /api/plugins`, `DELETE /api/plugins/<id>`, `POST /api/infer/plugin/<id>` — plugins run on ISNet-small and appear in `/api/tools`. |
| 25 | infra | ✅ Docker image for self-hosting | `Dockerfile` + `.dockerignore` — `docker run -p 3000:3000 tools-ai`. |
| 26 | quality | ✅ WCAG AA accessibility audit + opt-in perf telemetry | Skip links, nav labels, focus outlines, keyboard access, ARIA roles (en/bn). Telemetry is local/opt-in and exportable via settings JSON. |
| 27 | features | ✅ Image Compressor (100% client-side, no model needed) | Canvas-based JPEG/WebP compression with quality slider, max-dimension resize, approximate target-size compression, and before/after size comparison. |
| 28 | features | ✅ Grayscale Converter (100% client-side, no model needed) | Luminance/average/desaturation/channel modes, invert toggle, format/quality/max-dim settings. |
| 29 | features | ✅ Rotate / Flip (100% client-side, no model needed) | 0°/90°/180°/270° rotation plus horizontal/vertical flip. |
| 30 | features | ✅ Image Resizer (100% client-side, no model needed) | Resize by percentage, width, height, or exact dimensions with aspect-ratio lock. |
| 31 | features | ✅ Image Crop (100% client-side, no model needed) | Draggable/resizable crop overlay + percentage controls + aspect ratio presets (1:1, 4:3, 3:2, 16:9). |
| 32 | features | ✅ Color Adjust (100% client-side, no model needed) | Brightness/contrast/saturation/hue adjustment with format/quality settings. |
| 33 | features | ✅ Image Filters (100% client-side, no model needed) | Sepia, invert, grayscale, blur, sharpen, emboss. |
| 34 | features | ✅ Text Overlay (100% client-side, no model needed) | Text overlay with font/color/size/position/stroke/opacity controls. |
| 35 | features | ✅ Border / Frame (100% client-side, no model needed) | Border/frame with color/width/rounded corners/inner-border options. |
| 36 | features | ✅ Image Metadata / EXIF Reader (100% client-side, no model needed) | EXIF/metadata reader for JPEG/PNG/WebP with JSON copy/export, GPS warning, and metadata-stripped download. |

## How to add an item

Append a row to the table above, mirror it in `public/roadmap.html`, and (if it changes the
user-visible tool surface) update `config/tools.json`.