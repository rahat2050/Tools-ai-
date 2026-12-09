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
| 21 | features | ✅ ID Photo Maker (uses Background Remover cutout + plain background compositing) | Face/Plate Blur still needs a detection model |
| 22 | performance | ✅ Tiled/streaming inference above 40 MP | Images up to 160 MP processed in overlapping 2048×2048 tiles with blended seams |
| 23 | platform | ✅ Accounts with encrypted settings sync | Sign up/sign in with PBKDF2 + AES-GCM. Settings export/import as encrypted backup blob for cross-device sync. Toggle in global settings. Metered hosting deferred. |
| 24 | platform | ✅ Plugin SDK for third-party tools on the verified runtime | `POST /api/plugins/register`, `GET /api/plugins`, `DELETE /api/plugins/<id>`, `POST /api/infer/plugin/<id>` — plugins run on ISNet-small and appear in /api/tools |
| 25 | infra | ✅ Docker image for self-hosting | `Dockerfile` + `.dockerignore` — `docker run -p 3000:3000 tools-ai` |
| 26 | quality | ✅ WCAG AA accessibility audit + opt-in perf telemetry | Skip links, nav labels, focus outlines, keyboard access, ARIA roles (en/bn). Telemetry: opt-in localStorage metrics (infer/upscale/matting/decontaminate counts + timing), toggle in global settings, export via settings JSON. |

## How to add an item

Append a row to the table above, mirror it in `public/roadmap.html`, and (if it changes the
user-visible tool surface) update `config/tools.json`.