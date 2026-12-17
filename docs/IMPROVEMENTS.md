# Tools AI — service improvement list

Canonical list of what to improve in the service. The live version lives at `/roadmap.html`.
Status legend: ✅ shipped · 🚧 in progress / next · ⏳ later. Historical entries may be outdated; see `IMPLEMENTATION-PROGRESS-BN.md` for the current audit and limitations.

## v0.2.0 — shipped

| # | Area | Improvement | Why it matters |
|---|------|-------------|----------------|
| 1 | reliability | ✅ Hybrid inference: local WASM when the browser is cross-origin isolated, server API otherwise | Tool works in every browser context, including framed previews that block `SharedArrayBuffer` |
| 2 | api | ✅ Public endpoint `POST /api/infer/remove-bg` (raw RGBA in → uint16 mask out) | Headless/batch usage without a browser |
| 3 | performance | ✅ Browser model cache (Cache API) + sha256-verified 3-part model assembly served as one file | 42 MB model is cached; SHA-256 detects a damaged or mismatched model, but does not protect against a compromised application or server |
| 4 | control | ✅ Per-tool enable/disable switch + schema-driven settings drawer on the dashboard | Users decide which tools exist for them and how parameters behave |
| 5 | control | ✅ Live mask controls: threshold, edge feather, alpha gamma, presets, run-mode + thread selectors | Local masks can be re-shaped; changing server-composited mask settings requires running inference again |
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
| 15 | devex | ✅ CI: GitHub Actions runs syntax checks, registry/i18n invariants, model smoke, jsdom page-boot, regression tests and a real Chromium suite on every push | Model, page and browser regressions fail the build before release |

## v0.4 — in progress / next

| # | Area | Improvement | Why it matters |
|---|------|-------------|----------------|
| 16 | features | ✅ Second model: 2×/4× ESPCN upscaler on the same runtime → "Image Upscaler" goes live | Reuses ORT plumbing; first planned registry tool |
| 17 | quality | ✅ Server-mode alpha matting for fine hair strands (guided filter refinement) | Decontamination shipped; matting refines hair/fur edges via guided filter |
| 18 | api | ✅ Fetch-by-URL input for the inference API (with SSRF guards) | `POST /api/infer/remove-bg` and `/api/infer/upscale` both accept JSON `{"url": "https://…"}` via `fetchImageBytes()` |
| 19 | performance | ⏳ WebGPU execution provider when available (jsep WASM build) | Requires client-side GPU hardware — not feasible in server-side sandbox; falls back to WASM |
| 20 | features | ✅ Server-side batch: multi-image ZIP endpoint for headless pipelines | `POST /api/infer/remove-bg/batch` returns ZIP of RGBA PNG cutouts |

## v0.4+ — later

| # | Area | Improvement | Why it matters |
|---|------|-------------|----------------|
| 21 | features | ✅ ID Photo Maker (uses Background Remover cutout + plain background compositing) | Passport/ID ratios on plain background, print-sheet layout. |
| 21b | features | ⏳ Face / Plate Blur | Planned, disabled; requires implementation and validation of face and plate detectors, not just a model file. |
| 27 | features | ✅ Image Compressor (100% client-side, no model needed) | Canvas-based JPEG/WebP compression with quality slider, max-dimension resize, before/after size comparison. Works immediately without any model. |
| 28 | features | ✅ Grayscale Converter (100% client-side, no model needed) | Canvas-based grayscale conversion with luminance/average/desaturation/channel modes, invert toggle, format/quality/max-dim settings. |
| 29 | features | ✅ Rotate / Flip (100% client-side, no model needed) | Canvas-based rotation (0°/90°/180°/270°) and horizontal/vertical flipping with format/quality settings. |
| 30 | features | ✅ Image Resizer (100% client-side, no model needed) | Canvas-based resizing by percentage, width, height, or exact dimensions with aspect-ratio lock. |
| 31 | features | ✅ Image Crop (100% client-side, no model needed) | Canvas-based crop with percentage sliders and aspect ratio presets (1:1, 4:3, 3:2, 16:9). Works immediately without any model. |
| 34 | features | ✅ Text Overlay (100% client-side, no model needed) | Canvas-based text overlay with font/color/size/position/stroke/opacity controls. Works immediately without any model. |
| 35 | features | ✅ Border / Frame (100% client-side, no model needed) | Canvas-based border/frame with color/width/rounded-corner/inner-border options. Works immediately without any model. |
| 36 | features | ✅ Image Metadata / EXIF Reader (100% client-side, no model needed) | Best-effort EXIF and metadata reader for JPEG/PNG/WebP. Unsupported or hidden metadata may remain. Download metadata as JSON. |
| 22 | performance | 🚧 Large-image tiled inference | One synthetic 40.02 MP ONNX run passed at ~1.74 GiB RSS; 160 MP remains unvalidated. Server defaults to 16 MP; upscale has a 512-pixel input limit. |
| 23 | platform | ⏳ Accounts with encrypted settings sync | Disabled pending secure redesign and independent review; legacy data is retained and ordinary JSON export is unencrypted. |
| 24 | platform | ✅ Plugin SDK for third-party tools on the verified runtime | `POST /api/plugins/register`, `GET /api/plugins`, `DELETE /api/plugins/<id>`, `POST /api/infer/plugin/<id>` — plugins run on ISNet-small and appear in /api/tools |
| 25 | infra | ✅ Docker image for self-hosting | `Dockerfile` + `.dockerignore` — `docker run -p 3000:3000 tools-ai` |
| 26 | quality | 🚧 Accessibility and opt-in perf telemetry | Accessibility features exist, but no WCAG AA audit or compliance claim has been established; independent testing remains necessary. |

## How to add an item

Append a row to the table above, mirror it in `public/roadmap.html`, and (if it changes the
user-visible tool surface) update `config/tools.json`.
---

# 2026-12 audit pass — fixed and next

Full findings: `docs/AUDIT.md`. This section is the prioritised work list that came out of it.

## Shipped in the audit pass (this branch)

| # | Area | Change |
|---|------|--------|
| 37 | reliability | Nine tool pages booted into a `TypeError` (wrong `renderControls()` signature, `boot()` never called, processing function renamed over a DOM id). All fixed; every page is now boot-tested in CI. |
| 38 | reliability | `id-photo` and `upscale` used inline `<script type="module">` that the app's own CSP blocked — extraction to `/js/id-photo.js` and `/js/upscale.js`, plus the missing `loadI18n`/`setTheme`/`recordTelemetry` exports. |
| 39 | runtime | `decodeURIComponent()` threw outside the request `try` — a single `/%zz` request killed the process. Now validated and answered with 400. |
| 40 | security | Per-IP rate limiting for all inference/write endpoints; unknown API methods answer 405 JSON and `OPTIONS` answers 204 instead of a 404 HTML page. |
| 41 | data | Plugin registrations survive restart (`.cache/plugins.json`); ETag/If-None-Match now produce 304s. |
| 42 | correctness | Grayscale batch encoded `image/compress`/`.compress`, grayscale JPEG encoded PNG, download extensions ignored JPEG, boolean toggles compared to the string `"true"`, ID-photo quality defaulted to 0.92 on a 0–100 slider. |
| 43 | settings | Dashboard settings drawer values are now read by the tool pages (`store.effectiveSettings`); every page hydrates the stored language, theme and per-tool values on boot. |
| 44 | i18n | One shared `bootChrome()` sweep translates the static markup on every tool page; the `a11y.*`/`telemetry.*`/`acct.*` keys that only existed as `*Bn` are normalised; the Bengali Devanagari typos are fixed; unused/undeclared keys are checked in CI. |
| 45 | ui | Undefined CSS tokens (`--ok-fg`, `--err-fg`, `--warn-bg`, `--warn-fg`, `--muted-bg`, `--fg`) are defined; all schema groups have EN/BN labels; malformed `crop.html` markup fixed; roadmap styles are a real stylesheet instead of an inline block. |
| 46 | pwa/SEO | Web app manifest, icon, robots.txt, per-page description/OG tags, and a service worker that precaches all 14 tools, version-busts its cache and never caches an error page. |
| 47 | infra | `.gitignore`/`.dockerignore` repaired, one version string sourced from `package.json`, and CI split into syntax + invariants + model smoke + real page-boot. |
| 48b | i18n | **Per-locale i18n gate + toast hygiene (2026-12-16 phase 1):** `check-registry.mjs` now requires every used key in **both** `en` and `bn`, rejects BN values with no Bengali text, bans hardcoded `toast('…')`/fallback/inline-locale strings, and rejects unsupported `data-i18n-*` attributes. The five keys that were missing in BN (`cc.batch.title/runAll/zip`, `status.idle/error`), 35 hardcoded English toast call sites, six Bengali typos (`টেক্সত`, `নিখিল`, `বন ডান প্রান্ত`, `মোড়ে`) and the Bengali `telemetry.title` in the EN locale were fixed; `index.html` gained OG/Twitter tags and the service-worker shell cache was bumped. | Untranslated UI can no longer reach CI green |

## Next (recommended, highest value first)

| # | Area | Idea | Why |
|---|------|------|-----|
| 48 | features | Finish Face / Plate Blur (ship `yunet.onnx` + wire `handleFaceBlur`) and validate detection; the tool is disabled until then | A product promise that cannot work today |
| 49 | features | Add a **Convert** tool (PNG ↔ JPEG ↔ WebP ↔ AVIF) and **PDF ↔ image** | Highest search demand in an image toolkit; both are pure canvas work |
| 50 | quality | ✅ Real-browser pixel-test rounded corners + inner border in `border.js` — covered by `scripts/check-browser.mjs` ("border corners/inner frame", light/dark, 320 px) | Settings that silently do nothing |
| 51 | quality | Use `INFER_TIMEOUT_MS` with `AbortSignal` on request + inference | Hung requests currently hold the WASM queue |
| 52 | quality | EXIF auto-orient on upload (`createImageBitmap(..., { imageOrientation: 'from-image' })`) | Phone photos come in rotated today |
| 53 | arch | Extract the ~12 copy-pasted `toast/setStatus/setProgress/formatBytes/download/loadFile` helpers into one `ui.js` (~13 KB duplicated now) | Every fix currently has to be applied 12 times |
| 54 | arch | Turn the 12 copy-pasted tool pages into one shell + `tool-page.js` driven by `config/tools.json` | Pages drift (that is how the audit bugs appeared) |
| 55 | perf | Serve pre-compressed static assets (brotli/gzip) and lazy-load per-tool modules | ~40 % smaller JS on first visit |
| 56 | perf | WebGPU execution provider when available, WASM fallback | 5–10× faster masks on capable hardware |
| 57 | perf | Keep the 42 MB model as parts + stream, or `fs.sendFile`, instead of a permanent `Buffer` + disk copy | Halves resident memory per instance |
| 58 | platform | Harden and independently review plugin execution sandbox | Plugin writes now require an admin key |
| 59 | ux | Batch mode for the remaining tools, and a persistent job list across pages | Batch exists on 9 of 14 tools |
| 60 | ux | Upload multiple files → one ZIP, and “recent files” thumbnails in the dashboard | Repeat-work loop |
| 61 | ux | Skeleton/loading states + error boundary per page instead of a single toast | “Failed to load tool” was invisible before |
| 62 | i18n | Move to per-locale JSON files and a CI completeness gate | `i18n.js` is one 914-line file with 170 unused keys |
| 63 | docs | Generate `/api/docs` from the route table and publish a real OpenAPI file | The README table is manual today |
| 64 | observability | `/api/metrics` (Prometheus text) + request-id logs | Health JSON is the only signal |
