# Tools AI — full site audit (historical snapshot, 2026-12-11)

> **Current status (2026-12-14):** Face / Plate Blur now has a checked-in, checksum-verified server
> prototype and API/UI regression coverage, but it remains `planned` and disabled. Validation found
> that the LPD-YuNet model misses representative German plates, so it is not advertised as general
> privacy protection. See `docs/PRIVACY-MODEL-VALIDATION.md`; the findings below describe the older
> commit and are not a current feature inventory. The complete current inventory is `docs/AUDIT-PLAN-BN-2026-12-16.md` (19 HTML pages, 15 tool entries); older page counts and findings below are historical, not current bug claims.

Scope: every file in the repo at commit `6492fa1` — server, registry, 16 HTML pages,
23 JS modules, CSS, service worker, docs, CI, Docker.
Method: static analysis (duplicate/undefined references, schema↔UI drift, i18n key diff,
CSS token usage, DOM-id cross-check), a jsdom boot harness that executes every page script
against the live server, and live HTTP probes of the running service.

Legend: **P0** = users get a broken feature · **P1** = wrong output/data loss · **P2** = polish/consistency.

---

## 1. What the site actually contains (inventory)

| Layer | Items |
|---|---|
| Pages | `/`, `/roadmap.html`, 14 tool pages (`/tools/*.html`) |
| Tools (registry `config/tools.json`, 14) | background remover, ID photo, upscaler, face/plate blur, compressor, grayscale, rotate/flip, resizer, crop, color adjust, filters, text overlay, border/frame, metadata |
| Models | ISNet-small (42 MB, 3-part, sha256-verified), ESPCN ×4 super-resolution, YuNet face detect (**missing file**) |
| API | `/api/health`, `/api/tools`, `/v1/isnet-small.onnx`, `/v1/espcn_x4.onnx`, `/api/infer/remove-bg`, `/api/infer/upscale`, `/api/infer/face-blur`, `/api/infer/remove-bg/batch`, `/api/fetch-image`, `/api/plugins`, `/api/plugins/register`, `DELETE /api/plugins/<id>`, `POST /api/infer/plugin/<id>` |
| Global features | EN/বাংলা i18n, light/dark theme, favorites, search, per-tool enable switch, schema-driven settings, export/import settings, local accounts (PBKDF2 + AES-GCM backup), opt-in telemetry, PWA/offline, Docker, CI smoke test, plugin SDK |
| Client-side tool features | drag-drop + clipboard paste, Ctrl+Enter / Ctrl+S, before-after compare, batch queue (12) + ZIP, format/quality/max-dimension controls, print-sheet (ID photo) |

---

## 2. P0 — pages and tools that were completely dead

| # | Where | Problem | Evidence | Status |
|---|---|---|---|---|
| 1 | `public/js/{adjust,border,compress,crop,filter,grayscale,resize,rotate,text-overlay}.js` | `renderControls()` was called as `(schema, container, values, callback)` but the real signature is `(container, schema, values, opts)` → **TypeError "schema is not iterable"** inside `boot()`, so the settings sidebar was empty and **every button did nothing** (no listeners were attached) | jsdom boot: `controls: 0`, toast “Failed to load tool” on all 9 pages | fixed |
| 2 | same 9 files | `boot()` was defined but **never called** (no `boot()` invocation at the end of the file) | `grep "boot()"` → declaration only | fixed |
| 3 | same 9 files + `filter.js`, `resize.js` | the main processing function had been renamed to the same name as the HTML control / event-handler (`function filter()`, `const resize = …`) → `ReferenceError: filter is not defined` once boot ran | jsdom boot after fix #1 | fixed |
| 4 | `crop.js` | `loadSettingsUI()` renamed but two call-sites still called it; then a leftover `$('#batchZipBtn')` lookup | jsdom boot trace | fixed |
| 5 | `public/tools/{id-photo,upscale}.html` | inline `<script type="module">` is **blocked by the site's own CSP** (`script-src 'self'`, no nonce/hash) → both pages were static dead HTML in any browser | `curl -I` shows CSP; pages are the only two with inline modules | JS modules extracted (`/js/id-photo.js`, `/js/upscale.js`) |
| 6 | `id-photo.html` | imported `loadI18n`/`setTheme` from `i18n.js` and `recordTelemetry` from `store.js` — none of these were exported → module failed to load | `import` diff against module exports | exports added |
| 7 | `id-photo.html` | `const defaults = {}` never filled → `getSettings()` returned `{}` → `idType`/`bgColor` undefined | code path `composeIdPhoto(cutout, s.idType, s.bgColor)` | fixed (hydrated from registry + fallback) |
| 8 | `config/tools.json` | `id-photo` and `upscale` had **no `page` field** → dashboard “Open tool” button linked to `undefined` | registry dump | fixed |
| 9 | `crop.html` | malformed markup `<div …>Aspect ratio presets</h2>` (mismatched tag) broke the DOM tree so `batchPanel`/`batchRunBtn` were re-parented and not found | div balance check + jsdom | fixed |
| 10 | `switch` control in `controls.js` | `refs[s.key]` assigned before `s` exists in that branch (TDZ) → every `toggle` control threw | code read | fixed |
| 11 | `compress.js`, `metadata.js` | call `loadFiles()` which is not defined in those files (drop-a-file handler throws) | symbol search | fixed (delegates to `loadFile`) |
| 12 | `face-blur.js` | `$('#detectFaces')` / `#detectPlates` / `#modelNotice` don't exist in the page → boot threw before wiring | DOM id cross-check | null-guarded, registry marked `planned` |

## 3. P1 — wrong output, data loss, broken UX

| # | Where | Problem | Status |
|---|---|---|---|
| 13 | 9 tool pages | `loadSettings()` (and friends) wrote `document.getElementById('…').value` for elements that no longer existed → threw at the end of boot | guarded |
| 14 | `grayscale.js` | batch encoded `image/compress` (invalid MIME) and named files `*.compress`; single-image JPEG option encoded PNG | fixed |
| 15 | 6 tool pages | download extension ignored `jpeg` (always `.png`/`.jpg` mismatch) | fixed |
| 16 | `border.js`, `text-overlay.js` | boolean settings compared as `s.rounded === 'true'` but the schema stores real booleans → toggle never took effect | fixed |
| 17 | `id-photo` schema | `quality` default `0.92` with `min 0.5 / max 1` on a 10–100 slider; `canvas.toBlob` then got `0.0092` | fixed (10–100 + normalised) |
| 18 | 9 tool pages | settings drawer on the dashboard saved per-tool values that the tool page never read (only `remove-bg` did) | tool pages now hydrate from `store.effectiveSettings()` |
| 19 | every tool page | page never ran `setLang()`, so `data-i18n` text stayed English even in Bengali mode; no shared header code | one shared `bootChrome()`/`sweepI18n()` per page |
| 20 | every tool page | a control change only updated the status line — no toast, no `aria-live` feedback | `notifyStatus()` (status + toast) |
| 21 | `metadata.html` | `viewOriginal` lookup when metadata mode has no such element | optional-chained |
| 22 | UI | `--ok-fg`, `--err-fg`, `--warn-bg`, `--warn-fg`, `--muted-bg`, `--fg` were used in 6 places but **never defined** → invisible/invalid colours | defined in `:root` (+ dark theme) |
| 23 | 8 of 10 schema groups | `GROUP_LABELS` only knew 3 groups → raw `compression`, `border`, `position` headings leaked into the UI | all groups labelled EN/BN |
| 24 | 14 pages | no `meta description`, no OpenGraph, no `manifest`, no icon/robots file | added (description generated from registry) |
| 25 | Bengali strings | `to.title` = “টেক্সট ওভারলेय” (Devanagari), `a11y.skip` left English in the BN block, and `a11y.*`/`telemetry.*`/`acct.*` existed **only as `XBn` keys** so `t('X')` fell back to English | fixed + normalised |

## 4. P1 — server / service

| # | Problem | Impact | Status |
|---|---|---|---|
| 26 | `decodeURIComponent(url.pathname)` was outside the try block | **one request to `/%zz` crashed the whole server** (verified: process exit, all later requests refused) | fixed → 400 |
| 27 | no rate limiting on inference/plugin endpoints | trivial DoS / GPU-less WASM OOM | fixed (per-IP window) |
| 28 | plugin registrations lived in memory | lost on every restart | persisted to `.cache/plugins.json` |
| 29 | `ETag`/`Last-Modified` sent but never compared | every navigation re-downloaded everything | `If-None-Match` → 304 |
| 30 | unknown methods on `/api/*` fell through to the static handler → HTML 404 page for an API call; no `OPTIONS` | broken CORS pre-flight + confusing errors | 405 JSON + 204 OPTIONS |
| 31 | `espcn_x4.onnx` ETag was double-escaped (`W/\"…\"`) | malformed header | fixed |
| 32 | `/api/health` reported `0.4.0`, `package.json`/registry `0.3.0`, dashboard pill `0.2.0` | three versions in one app | server reads `package.json`; pill fixed |
| 33 | `INFER_TIMEOUT_MS` declared but unused | abandoned requests keep a WASM queue slot | noted (see report) |
| 34 | `.dockerignore`/`.gitignore` broken/misaligned | `.gitignore` missing final newline (`.DS_Store.git` glob), Docker shipped `docs/` | rewritten |

## 5. Duplication (“একই জিনিস দুইবার”)

| Item | Count | Where |
|---|---|---|
| `toast()`, `setStatus()`, `setProgress()`, `formatBytes()` | 12 / 12 / 12 / 10 identical copies | every tool page |
| `download()`, `loadFile()`, `loadFiles()` | 10–11 bespoke copies | every tool page |
| `processBatchItem()` | 9 copies, 5 identical bodies | every tool page |
| whole `<header>/<footer>/<dropzone>/<tool-layout>` shell | ~60 lines × 12 pages | every tool page |
| “Before / After” compare markup + `.compare-grid`, `.size-badge` | 9 pages (CSS components never defined) | tool pages |
| mime/extension guessing (`s.format === 'webp' ? …`) | 16 copies | 10 modules |
| settings bootstrap (`state.settings = {…}` defaults) | 12 copies, drifting from `config/tools.json` | tool pages |
| docs claims | `docs/IMPROVEMENTS.md` rows **32/33 listed twice**, numbering skips 21→27, `roadmap.html` shows shipped work as “in progress” | docs |

## 6. Missing / unnecessary

* **Missing:** PWA manifest + icon, robots.txt, 304s, rate limiting, JSON errors for bad methods, `.gitignore` newline, per-page meta description, BN translations for 6 keys, `loadI18n`/`setTheme` exports, plugin persistence, `page` fields for two tools, `aria-label` translations.
* **Unnecessary at the historical snapshot:** 386-line `i18n.js` with 170 unused keys and two parallel styles (`'x'`+`'xBn'` vs separate `bn` block); 13 unused imports per tool page; dead `INFER_TIMEOUT_MS`; `radius`/`rounded` schema knobs with no implementation (rounded corners were never drawn); `detectPlates` before a detector existed; a 42 MB model kept in memory in two places (`modelBuffer` + `.cache/isnet-small.onnx`). The current Face / Plate prototype is intentionally retained for validation, not advertised as available.

## 7. Verified working (do not “fix”)

* Model assembly + sha256 + `.cache` warm start; tiered 40 MP single-pass → 160 MP tiled inference with blended seams; serialized inference queue.
* SSRF guard tested live: `http://127.0.0.1`, `http://169.254.169.254` correctly rejected; redirects re-checked, 20 MB cap, content-type allow-list.
* COOP/COEP/CSP/nosniff/Permissions-Policy headers on every response; path-traversal guard; zero npm dependencies.
* `scripts/smoke.mjs` (model checksum + deterministic mask) still passes; CI runs `node --check` over all JS.
* All 16 routes return 200; all static id references resolve; the dashboard, roadmap and every tool page now boot with **zero console errors** in the jsdom harness.

## 8. How this report maps to the fixes in this branch

`docs/AUDIT.md` (this file) is the “what was wrong” list. The changes in the branch are grouped as:
critical boot fixes (#1–12), correctness fixes (#13–25), service fixes (#26–34), and
duplication/consistency work (#35+). Remaining ideas and a prioritised plan are in
`docs/IMPROVEMENTS.md` (next section, “2026-12 audit”).
