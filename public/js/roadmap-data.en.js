// Roadmap content data — English source locale. Keep group/item structure aligned with bn.
export default [
  {
    "status": "done",
    "version": "Phase 2 · 2026-12",
    "subtitle": "Reliability · accessibility · architecture",
    "items": [
      {
        "status": "done",
        "category": "i18n",
        "title": "Per-locale English and Bengali string modules; remove unused translation keys",
        "detail": "The locale completeness gate catches missing or unused keys before CI can pass."
      },
      {
        "status": "done",
        "category": "architecture",
        "title": "Shared ui.js helpers used across 11 image editors",
        "detail": "Toast, status, progress, byte formatting, static i18n sweep and page chrome now have one implementation."
      },
      {
        "status": "done",
        "category": "quality",
        "title": "Shell consistency gate for 19 public pages",
        "detail": "Navigation labels, landmarks, footer structure and English fallbacks are checked automatically."
      },
      {
        "status": "done",
        "category": "features",
        "title": "Batch processing on ID Photo Maker and Image Upscaler",
        "detail": "Multi-select, sequential server inference, per-file results and ZIP downloads reuse the shared batch queue."
      },
      {
        "status": "done",
        "category": "accessibility",
        "title": "Loading skeletons and a page-level runtime error boundary",
        "detail": "Registry-driven controls show progress placeholders; unexpected runtime failures are announced in the active locale."
      },
      {
        "status": "done",
        "category": "reliability",
        "title": "Branded bilingual 404 page served with the correct HTTP status",
        "detail": "Unknown static routes keep the site shell; API errors remain JSON and missing assets remain 404."
      },
      {
        "status": "done",
        "category": "performance",
        "title": "Gzip compression also covers JavaScript module assets (.mjs)",
        "detail": "Existing on-demand compression is verified for the lazy-loaded ONNX Runtime bundle."
      },
      {
        "status": "done",
        "category": "reach",
        "title": "Roadmap content is data-driven in English and Bengali",
        "detail": "The same section and item structure feeds both locales, keeping shipped and planned work in sync."
      },
      {
        "status": "done",
        "category": "privacy",
        "title": "Bilingual privacy and image-processing guide",
        "detail": "A shared footer link explains which tools process images locally, when consented server processing occurs, and what browser data may be stored."
      },
      {
        "status": "done",
        "category": "onboarding",
        "title": "Task-based dashboard shortcuts with local/server processing labels",
        "detail": "Five common tasks lead directly to their tools, with bilingual descriptions and clear consent/local-processing hints."
      }
    ]
  },
  {
    "status": "done",
    "version": "v0.3.0",
    "subtitle": "Features · quality · reach",
    "items": [
      {
        "status": "done",
        "category": "features",
        "title": "Batch mode: queue up to 12 images, sequential inference with per-item status, one-click ZIP export",
        "detail": "Product-photo workflows no longer need one upload per image."
      },
      {
        "status": "done",
        "category": "quality",
        "title": "Edge decontamination: background-colour fringe removed from semi-transparent edge pixels",
        "detail": "Cuts no longer carry a halo of the old background colour."
      },
      {
        "status": "done",
        "category": "api",
        "title": "Server accepts image/png directly (pure-JS PNG decoder, 8/16-bit, non-interlaced)",
        "detail": "API users upload files instead of decoding pixels in a browser first."
      },
      {
        "status": "done",
        "category": "reliability",
        "title": "PWA: service worker precaches the app shell and runtime binaries; works offline after first visit",
        "detail": "Flaky networks stop blocking work; repeat visits start instantly."
      },
      {
        "status": "done",
        "category": "devex",
        "title": "CI: GitHub Actions runs syntax checks, registry/i18n invariants, model smoke, jsdom page-boot, regression tests and a real Chromium suite on every push",
        "detail": "Model, page and browser regressions fail the build before release."
      },
      {
        "status": "done",
        "category": "quality",
        "title": "Real-browser pixel tests for Border / Frame (rounded corners + inner frame)",
        "detail": "Covered by the Chromium suite in light/dark at 320 px, alongside axe checks."
      }
    ]
  },
  {
    "status": "done",
    "version": "v0.2.0",
    "subtitle": "Performance · reliability · control",
    "items": [
      {
        "status": "done",
        "category": "reliability",
        "title": "Hybrid inference: local WASM when the browser is cross-origin isolated, server API otherwise",
        "detail": "The tool now works in every browser context, including framed previews that block SharedArrayBuffer."
      },
      {
        "status": "done",
        "category": "api",
        "title": "Public inference endpoint POST /api/infer/remove-bg (raw RGBA in → uint16 mask out)",
        "detail": "Headless and batch usage without a browser; same checksum-verified model as local mode."
      },
      {
        "status": "done",
        "category": "performance",
        "title": "Browser model cache (Cache API) + sha256-verified 3-part model assembly served as one file",
        "detail": "The 42 MB model downloads once; repeat visits load instantly and tampering is impossible."
      },
      {
        "status": "done",
        "category": "control",
        "title": "Per-tool enable/disable switch and schema-driven settings drawer on the dashboard",
        "detail": "Users decide which tools exist for them and how every parameter behaves; stored locally only."
      },
      {
        "status": "done",
        "category": "control",
        "title": "Live mask controls: threshold, edge feather, alpha gamma, presets, run-mode and thread selectors",
        "detail": "Quality tuning without re-running inference; execution power is user-selectable."
      },
      {
        "status": "done",
        "category": "control",
        "title": "Settings export/import (JSON), global reset, model-cache clear",
        "detail": "Your configuration is portable and disposable on your terms."
      },
      {
        "status": "done",
        "category": "ux",
        "title": "English/বাংলা interface, light/dark theme, drag-drop + clipboard paste, compare slider, keyboard shortcuts",
        "detail": "Faster input loop and a UI that matches the user's language and eyes."
      },
      {
        "status": "done",
        "category": "config",
        "title": "Tool registry in config/tools.json — adding or retiring a tool is a config change",
        "detail": "The dashboard, settings schema and docs all derive from one source of truth."
      },
      {
        "status": "done",
        "category": "security",
        "title": "COOP/COEP (required by the threaded WASM runtime), strict CSP, nosniff, path-traversal guards, zero npm dependencies",
        "detail": "Smaller attack surface; the server has no supply chain to poison."
      },
      {
        "status": "done",
        "category": "reliability",
        "title": "/api/health + request/inference counters and structured server logs",
        "detail": "Observability from day one, without a metrics stack."
      }
    ]
  },
  {
    "status": "done",
    "version": "v0.4",
    "subtitle": "Quality · API · reach",
    "items": [
      {
        "status": "done",
        "category": "features",
        "title": "2×/4× output on the ESPCN x4 runtime → \"Image Upscaler\" tool goes live",
        "detail": "Reuses ORT plumbing; 2× bilinearly downsamples the x4 result rather than using a separate native x2 model."
      },
      {
        "status": "done",
        "category": "quality",
        "title": "Server-mode alpha matting for fine hair strands (guided filter refinement)",
        "detail": "Decontamination shipped in v0.3; matting refines hair/fur edges via guided filter on the server; upload consent is required."
      },
      {
        "status": "done",
        "category": "api",
        "title": "Fetch-by-URL input for the inference API (with SSRF guards)",
        "detail": "PNG decode shipped in v0.3; URL input is the last API ergonomics step."
      },
      {
        "status": "done",
        "category": "features",
        "title": "Batch on the server: multi-image ZIP endpoint for headless pipelines",
        "detail": "Mirrors the browser batch mode for API users."
      },
      {
        "status": "done",
        "category": "quality",
        "title": "Per-locale i18n gate in CI: every used key must exist in EN and BN with real Bengali text, and user-facing toasts must go through t()",
        "detail": "Untranslated keys, leftover English toasts and unsupported data-i18n-* attributes now fail the build."
      }
    ]
  },
  {
    "status": "done",
    "version": "v0.3",
    "subtitle": "Tools · platform · polish",
    "items": [
      {
        "status": "done",
        "category": "features",
        "title": "ID Photo Maker — passport/ID ratios on plain background, print-sheet layout. Uses Background Remover cutout.",
        "detail": "Composites built on segmentation."
      },
      {
        "status": "done",
        "category": "features",
        "title": "Image Compressor — client-side JPEG/WebP compression with quality + resize",
        "detail": "100% browser-side, no model needed. Quality slider, max-dimension resize, before/after size comparison."
      },
      {
        "status": "done",
        "category": "features",
        "title": "Grayscale Converter — luminance/average/desaturation/channel modes with invert",
        "detail": "100% browser-side canvas conversion, no model needed."
      },
      {
        "status": "done",
        "category": "features",
        "title": "Rotate / Flip — 0°/90°/180°/270° rotation plus horizontal/vertical flip",
        "detail": "100% browser-side canvas transform, no model needed."
      },
      {
        "status": "done",
        "category": "features",
        "title": "Image Resizer — percentage/width/height/exact dimensions with aspect lock",
        "detail": "100% browser-side canvas resize, no model needed."
      },
      {
        "status": "done",
        "category": "features",
        "title": "Image Crop — percentage sliders + aspect ratio presets (1:1, 4:3, 3:2, 16:9)",
        "detail": "100% browser-side canvas crop, no model needed."
      },
      {
        "status": "done",
        "category": "features",
        "title": "Color Adjust — brightness/contrast/saturation/hue adjustment",
        "detail": "100% browser-side canvas color matrix, no model needed."
      },
      {
        "status": "done",
        "category": "features",
        "title": "Image Filters — sepia/invert/grayscale/blur/sharpen/emboss",
        "detail": "100% browser-side canvas filters, no model needed."
      },
      {
        "status": "done",
        "category": "features",
        "title": "Text Overlay — text overlay with font/color/size/position/stroke/opacity",
        "detail": "100% browser-side canvas text, no model needed."
      },
      {
        "status": "done",
        "category": "features",
        "title": "Border / Frame — color/width/rounded-corner/inner-border options",
        "detail": "100% browser-side canvas border, no model needed."
      },
      {
        "status": "done",
        "category": "features",
        "title": "Image Metadata / EXIF Reader — dimensions, GPS, camera info, JSON export",
        "detail": "Best-effort browser-side reader; unsupported or hidden metadata may remain."
      },
      {
        "status": "soon",
        "category": "features",
        "title": "Face / Plate Blur — blur faces/license plates before sharing",
        "detail": "Planned and disabled; face and plate detection still need implementation and validation."
      },
      {
        "status": "soon",
        "category": "performance",
        "title": "Large-image tiled inference",
        "detail": "One 40.02 MP synthetic ONNX test passed; 160 MP remains unvalidated. The server defaults to a 16 MP cap; upscale has a 512-pixel input limit."
      },
      {
        "status": "soon",
        "category": "platform",
        "title": "Accounts with encrypted settings sync",
        "detail": "Disabled pending secure redesign and independent review; ordinary JSON export is not encrypted."
      },
      {
        "status": "done",
        "category": "platform",
        "title": "Plugin SDK — third-party tools on the verified runtime",
        "detail": "POST /api/plugins/register, GET /api/plugins, DELETE /api/plugins/{id}, POST /api/infer/plugin/{id} — plugins run on ISNet-small and appear in /api/tools."
      },
      {
        "status": "done",
        "category": "infra",
        "title": "Docker image for self-hosting",
        "detail": "`Dockerfile` + `.dockerignore` — `docker run -p 3000:3000 tools-ai` for one-command deployment."
      },
      {
        "status": "soon",
        "category": "quality",
        "title": "Independent accessibility audit",
        "detail": "Accessibility features exist, but WCAG AA compliance has not been verified."
      },
      {
        "status": "done",
        "category": "quality",
        "title": "Opt-in performance telemetry",
        "detail": "LocalStorage metrics (infer/upscale/matting/decontaminate counts + timing), toggle in global settings, export via settings JSON. Never leaves your browser."
      }
    ]
  },
  {
    "status": "later",
    "version": "v0.5+",
    "subtitle": "Audit findings and bigger bets",
    "items": [
      {
        "status": "soon",
        "category": "features",
        "title": "Keep Face / Plate Blur disabled until detector coverage passes independent review",
        "detail": "The validation endpoint exists, but regional plate misses mean a successful response is not proof of privacy protection. Public uploads remain disabled pending approved detector/data provenance and privacy review."
      },
      {
        "status": "done",
        "category": "features",
        "title": "Convert tool (PNG / JPEG / WebP / AVIF) and PDF ↔ image",
        "detail": "Image/PDF bytes are processed locally; browser tests cover format conversion, multipage PDF round-trip, raster output and ZIP. AVIF encoding depends on native browser support."
      },
      {
        "status": "later",
        "category": "performance",
        "title": "WebGPU execution provider when available (jsep WASM build)",
        "detail": "10× faster masks on modern GPUs; falls back to WASM automatically."
      },
      {
        "status": "later",
        "category": "architecture",
        "title": "One shared tool shell instead of 12 hand-maintained pages",
        "detail": "The audit found 12 drifting page shells; shared ui.js helpers have already been extracted."
      },
      {
        "status": "later",
        "category": "platform",
        "title": "Independently review and harden the plugin run sandbox",
        "detail": "Plugin writes require an admin key; sandbox security still needs review."
      },
      {
        "status": "later",
        "category": "reach",
        "title": "Offline-first install prompt and OpenAPI docs at /api/docs",
        "detail": "Makes the PWA installable in practice and the API self-documenting."
      }
    ]
  }
];
