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

## v0.3 — in progress / next

| # | Area | Improvement | Why it matters |
|---|------|-------------|----------------|
| 11 | features | 🚧 Batch mode: queue several images, one-click ZIP export | Most requested workflow for product photos |
| 12 | quality | 🚧 Edge refinement: color decontamination + optional alpha matting for hair | Removes background fringe on cut edges |
| 13 | features | 🚧 Second model: 2×/4× ESPCN upscaler on the same runtime → "Image Upscaler" goes live | Reuses ORT plumbing; first planned registry tool |
| 14 | api | 🚧 Server-side image decoding (pure-JS PNG) + fetch-by-URL input | API users skip the browser-side decode step |
| 15 | performance | 🚧 WebGPU execution provider when available (jsep WASM build) | ~10× faster masks on modern GPUs; auto-fallback to WASM |
| 16 | reliability | 🚧 PWA service worker so tools work offline after first load | Flaky networks stop blocking work |
| 17 | devex | 🚧 CI smoke test: assemble model, verify sha256, run one inference, diff vs reference mask | Catches model/runtime regressions pre-release |

## v0.4+ — later

| # | Area | Improvement | Why it matters |
|---|------|-------------|----------------|
| 18 | features | ⏳ ID Photo Maker + Face/Plate Blur (registry entries reserved) | Composites built on segmentation |
| 19 | performance | ⏳ Tiled/streaming inference above 40 MP | Keeps memory flat on huge inputs |
| 20 | platform | ⏳ Optional accounts with encrypted settings sync; metered hosting for server inference | Cross-device convenience without losing local-first privacy |
| 21 | platform | ⏳ Plugin SDK for third-party tools on the verified runtime | Registry becomes an ecosystem |
| 22 | infra | ⏳ CDN for model assets + Docker image for self-hosting | Faster cold starts; one-command deploy |
| 23 | quality | ⏳ WCAG AA accessibility audit + opt-in perf telemetry | Usable by everyone; measured performance |

## How to add an item

Append a row to the table above, mirror it in `public/roadmap.html`, and (if it changes the
user-visible tool surface) update `config/tools.json`.