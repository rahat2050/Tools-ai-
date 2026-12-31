# Tools AI — বর্তমান পেজ ইনভেন্টরি ও দুই-ফেজ উন্নয়ন পরিকল্পনা

**রিভিউয়ের ভিত্তি:** বর্তমান checkout-এর `config/tools.json`, `public/`, `public/js/`, `server.js`, বিদ্যমান test scripts ও security/privacy notes।
**সীমা:** এটি repository/code ও স্বয়ংক্রিয় পরীক্ষার পর্যালোচনা; live production deployment, বাস্তব ফোন, Safari/Firefox, screen reader বা স্বাধীন security audit-এর ফল নয়। পুরোনো audit-এর historical findings-কে বর্তমান bug হিসেবে ধরা হয়নি।
**বর্তমান branch:** `arena/aef3dc04-tools-ai`।
**Phase 1 status:** Repository-side fixes and local gates completed; deployment/operator-specific and physical-device checklist remains an external release gate. See `docs/DEPLOYMENT-QA-BN.md`.

## সারসংক্ষেপ

- **২২টি HTML page:** Dashboard, Roadmap, Privacy, FAQ, About, API docs, styled 404 এবং ১৫টি tool page।
- **১৫টি registry tool:** ১৪টি `available`; Face / Plate Blur `planned`।
- Page title, H1 ও meta description-এর ২২টি page-এ উপস্থিতি source scan-এ দেখা হয়েছে। এটি পূর্ণ SEO বা usability audit নয়।
- Browser-local tools-এর পাশাপাশি Remove BG, ID Photo ও Upscale-এ server inference path আছে। Tool অনুযায়ী consent ও network behavior আলাদা।
- Face / Plate Blur public upload বন্ধ ও quality-gated। Account/backup independent security sign-off না হওয়া পর্যন্ত বন্ধ।
- **এই branch-এ local validation:** `npm run check`, `npm run check:openapi`, `npm run check:shell` (২২ পেজ), `npm run check:pages` (২২ পেজ), `npm test` (৫১/৫১), `npm run test:browser` (২২ page, 320px light/dark axe/overflow, EN/BN content, offline/runtime, tool workflows), optional `npm run benchmark:editor`, syntax sweep ও `git diff --check` পাস। Live deployment/physical-device QA আলাদা release gate।

## ১. HTML পেজের সম্পূর্ণ তালিকা

### মূল পেজ

| Path | পেজ/কাজ | বর্তমানে আছে | সমস্যা/যাচাই সীমা |
|---|---|---|---|
| `/` | Home / Dashboard | পাঁচটি task shortcut, category filter, tool cards/search/favorites/settings, theme/language, recent work/job center | Help/FAQ/About/API/privacy pages footer-এ linked; live deployment পরীক্ষা করা হয়নি। |
| `/roadmap.html` | Roadmap | English/Bengali data-driven roadmap | Roadmap-এর status ও release বাস্তব shipped code-এর সঙ্গে নিয়মিত মিলিয়ে রাখা দরকার। |
| `/privacy.html` | Privacy & image processing | EN/BN-এ browser-local বনাম server processing, browser storage, operational logs, Face Blur ও account/backup status; shared footer link | Deployment operator-এর retention/contact/legal তথ্য আলাদাভাবে প্রকাশ করতে হবে; পেজটি নিজে legal policy নয়। |
| `/faq.html` | Frequently Asked Questions | ছবি কোথায় process হয়, consent, Upscale, ID Photo, Metadata, Face Blur, account/backup ও PDF সম্পর্কে দ্বিভাষিক উত্তর | Host-specific policy/rules বদলালে operator-কে copy যাচাই করতে হবে। |
| `/about.html` | About Tools AI | Product scope, architecture ও safeguards-এর EN/BN পরিচিতি | Model/license details-এর canonical source license docs-ই থাকবে। |
| `/api-docs.html` (`/api/docs`) | API Documentation | OpenAPI 3.1 JSON থেকে endpoint list; upload/limit/prototype সতর্কতা; bilingual introduction | API schema server contract বদলালে একই release-এ আপডেট ও test করতে হবে। |
| `/404.html` | Not found | Styled branded 404 page | আগের audit-এর “unstyled” finding বর্তমান নয়; বাস্তব deployment-এ ভুল URL ও ভাষা আচরণ আলাদাভাবে smoke-test করা যেতে পারে। |

### Tool পেজ

| Path | নাম | বর্তমানে কী আছে | অবস্থা / যাচাইয়ের বিষয় |
|---|---|---|---|
| `/tools/adjust.html` | Color Adjust | Brightness, contrast, saturation, hue; browser processing; batch/history controls | Available; বিভিন্ন input/browser-এ visual output পরীক্ষা চলমান থাকা উচিত। |
| `/tools/border.html` | Border / Frame | Border, rounded/inner options; browser processing; batch/history | Available; অতিরিক্ত frame preset ও pixel-level output যাচাই করা যায়। |
| `/tools/compress.html` | Image Compressor | Browser-side JPEG/WebP compression, resize ও batch; bounded best-effort target size | Available; target miss স্পষ্ট জানায়; encoder/browser পার্থক্য বাস্তব device-এ যাচাই করতে হবে। |
| `/tools/convert.html` | Image Converter | PNG/JPEG/WebP/AVIF এবং PDF↔image; local browser processing | Available; AVIF encoding browser support-নির্ভর; encrypted/damaged/unsupported PDF ব্যর্থ হতে পারে। |
| `/tools/crop.html` | Image Crop | Interactive selection, aspect options, keyboard interaction, history এবং 320px Chromium touch emulation regression | Available; physical touch devices ও বিভিন্ন browser-এ হাতে পরীক্ষা দরকার। |
| `/tools/face-blur.html` | Face / Plate Blur | Planned notice; upload/drop/paste fail-closed/বন্ধ | **Available নয়।** Plate detector-এর regional coverage ব্যর্থতায় privacy quality gate অসম্পূর্ণ; public upload চালু করা যাবে না। |
| `/tools/filter.html` | Image Filters | Filter controls, browser processing, batch/history | Available; intensity presets/preview উন্নত করা যায়। |
| `/tools/grayscale.html` | Grayscale Converter | একাধিক grayscale mode, invert ও batch/history | Available; বড় blocker শনাক্ত নয়; preset/preview উন্নত করা যায়। |
| `/tools/id-photo.html` | ID Photo Maker | Photo ratio/background/print sheet; server background-removal; batch | Available; দেশভেদে official photo rules পরিবর্তিত—সরকারি compliance guarantee নয়। Server path-এর consent স্পষ্ট থাকতে হবে। |
| `/tools/metadata.html` | Image Metadata | Browser-local metadata পাঠক; batch/panel | Available; এটি metadata reader—metadata removal দাবি নয়। Parser-এর supported formats/limits ব্যাখ্যা করা যেতে পারে। |
| `/tools/remove-bg.html` | Background Remover | Browser WASM ও consent-সাপেক্ষ server inference; batch/ZIP | Available; local বনাম server path ও বড় image memory/performance-এর trade-off পরিষ্কার রাখা দরকার। |
| `/tools/resize.html` | Image Resizer | Percentage/width/height/exact sizing, high/medium/low resampling quality, aspect controls, batch/history | Available; অতিবৃহৎ output-এর memory প্রভাব physical device-এ মাপা বাকি। |
| `/tools/rotate.html` | Rotate / Flip | Rotation/flip, browser processing, batch/history | Available; EXIF orientation-যুক্ত mobile photo-তে end-to-end behavior পুনরায় যাচাই করা উচিত। |
| `/tools/text-overlay.html` | Text Overlay | Text/font/color/position controls, batch/history | Available; touch placement, wrapping ও mobile ergonomics উন্নত করা যায়। |
| `/tools/upscale.html` | Image Upscaler | Server-side ESPCN 2×/4× output; 2× downsamples x4; batch/ZIP | Available; upscale নতুন দৃশ্যমান detail নিশ্চিতভাবে উদ্ধার করে না; server processing ও consent বোঝাতে হবে। |

## ২. পেজ নয়, কিন্তু সাইটের কার্যকরী অংশ

| অংশ | বর্তমান অবস্থা | করণীয়/সতর্কতা |
|---|---|---|
| Shared UI ও localization | Shared UI, English/Bengali strings ও roadmap locale data আছে | নতুন/পরিবর্তিত text দুই locale-এ পূর্ণ; dynamic status/toast-ও অন্তর্ভুক্ত—এটি CI-তে বজায় রাখা। |
| Batch/history/result UI | একাধিক tool-এ batch; কিছু tool-এ undo/redo/history ও shared result controls | সব tool-এ parity ধরে নেওয়া যাবে না; tool-ভিত্তিক tests-এ বাস্তব coverage নথিভুক্ত করা। |
| PWA/service worker | Manifest, service worker, offline shell/cache | Versioned cache, failed response caching ও offline recovery regression tests বজায় রাখা। |
| API routes | `/api/health`, `/api/tools`, `/api/infer/remove-bg`, `/api/infer/remove-bg/batch`, `/api/infer/upscale`, `/api/infer/face-blur`, `/api/fetch-image`, plugin routes | API response/status ও privacy/consent tests বজায় রাখা; OpenAPI/API reference অনুপস্থিত। Face-blur route validation prototype—public feature নয়। |
| Model/static routes | `/v1/isnet-small.onnx`, `/v1/espcn_x4.onnx`, static assets, `/robots.txt`, `/sitemap.xml` | `PUBLIC_ORIGIN` deploy-এ configure/verify করা; sitemap origin request Host থেকে অনুমান করা হয় না। |
| Unknown routes | Unknown page-এর জন্য styled 404; unknown API route-এর JSON error handling | পুরোনো “unstyled 404” বা “face-blur 501” status-কে বর্তমান বলে পুনরাবৃত্তি নয়; exact behavior runtime tests দিয়ে যাচাই করতে হবে। |
| Privacy/security | Remove BG-তে server consent flow; converter/PDF local-only; Face Blur planned; Account/backup disabled | Processing location স্পষ্টভাবে জানাতে হবে। Account/backup independent security sign-off ছাড়া চালু নয়। |
| Content pages | Bilingual Privacy, FAQ, About ও API docs page আছে | Deployment-operator-specific retention/contact notice আলাদাভাবে পূরণ করা; API schema server contract-এর সঙ্গে sync রাখা। |
| Testing | Registry, page boot, Node regression ও browser test scripts আছে | Test pass live deployment, all browser compatibility বা independent audit-এর বিকল্প নয়। |

## ৩. দুই-ফেজ পরিকল্পনা

### ফেজ ১ — ভুল/অসম্পূর্ণতা ঠিক করা

**লক্ষ্য:** বর্তমান কাজ ও সীমা সঠিকভাবে জানানো, privacy ও compatibility ঝুঁকি কমানো এবং যাচাইযোগ্য quality gate বজায় রাখা।

- ✅ **Audit ও repository metadata sync:** ২২ page/১৫ tool/API inventory অনুযায়ী; package description আপডেট। পুরোনো audit historical হিসেবেই রাখা।
- ✅ **Privacy ও processing explanation:** `/privacy.html` দ্বিভাষিক; প্রতিটি page-এর footer থেকে link; local/server processing, consent, browser storage, logs, planned Face Blur ও disabled account/backup ব্যাখ্যা।
- ✅ **Tool claims:** ID Photo-র official compliance disclaimer বজায়; Metadata reader/removal পার্থক্য স্পষ্ট; Convert-এর local workflow ও Upscale/server behavior নথিভুক্ত।
- ✅ **Localization/content audit:** Privacy copy EN/BN; locale completeness, shell fallback ও bilingual roadmap CI checks-এ অন্তর্ভুক্ত।
- ✅ **Repository/deploy checklist:** `docs/DEPLOYMENT-QA-BN.md`-এ `PUBLIC_ORIGIN`, robots/sitemap, headers, HTTPS, limits, PWA ও operator privacy notice-এর test points। Shell cache version bump করে Privacy page precache।
- ✅ **Manual QA procedure:** একই checklist-এ mobile/touch, keyboard, screen reader, Firefox/Safari, local-vs-server network behavior-র record template।

**স্থানীয় exit gates:** `npm run check`, `npm run check:shell`, `npm test`, `npm run check:pages` এবং `npm run test:browser` pass; ২২ page boot; Face Blur/account disabled অবস্থায় থাকা।
**বাস্তব release gate:** production deployment-specific checklist ও বাস্তব physical-device/browser/screen-reader QA এই workspace থেকে সম্পন্ন হয়েছে বলা যাবে না; deployment owner-কে `docs/DEPLOYMENT-QA-BN.md` পূরণ করতে হবে। তাই repository Phase 1 complete; production sign-off pending.

### ফেজ ২ — উন্নত/নতুন সক্ষমতা

**লক্ষ্য:** Phase 1-এর verified foundation-এর ওপর ছোট, পরীক্ষাযোগ্য উন্নয়ন করা।

1. **Dashboard onboarding — সম্পন্ন:** পাঁচটি task shortcut, local/server processing label, responsive bilingual copy এবং AI/portrait, editing, conversion ও metadata category filter। Search/favorites-এর সঙ্গে filter behavior browser-tested।
2. **Editor experience — সম্পন্ন local scope:** interactive crop/pointer workflow, keyboard controls, before/after preview এবং supported editor settings-এর bounded undo/redo; resize interpolation quality option, single/batch output parity এবং 320px Chromium mobile-touch emulation test। এটি বাস্তব phone/tablet touch QA বা সব editor-এ identical history guarantee নয়; physical-device QA বাকি।
3. **Targeted tool enhancements — সম্পন্ন:** JPEG/WebP target-size best-effort workflow (সীমাবদ্ধ quality search, failure notice, batch warning); Resize resampling-quality; ID Photo-তে US/international/India/visa dimension presets ও compliance disclaimer; Convert-এ PNG/JPEG/WebP/AVIF/PDF guidance, browser encoder support অনুযায়ী error handling।
4. **Performance work — পরিমাপযোগ্য local subset সম্পন্ন:** optional `npm run benchmark:editor` 12.58 MP input-এ browser decode/draw/encode ও sampled Chromium-process-tree RSS রিপোর্ট করে; existing image/PDF ceilings, sequential bitmap decoding, lazy PDF.js/ONNX loads, gzip ও WASM fallback বজায়। Sandbox samples release notes-এ আছে; RSS প্রতি 100 ms-এ মাপা, app server বাদ, সংক্ষিপ্ত peak miss হতে পারে—বাস্তব ডিভাইসে দীর্ঘমেয়াদি profiling deployment/physical QA-তে বাকি। WebGPU enable করা হয়নি—integrity-pinned provider/runtime, representative benchmark ও tested fallback path নেই; unverified acceleration ইচ্ছাকৃতভাবে বাদ।
5. **Help/documentation — সম্পন্ন:** bilingual FAQ/About, privacy guide এবং OpenAPI 3.1 API reference; sitemap, service-worker shell, i18n, page-boot, accessibility, API spec checks-এ অন্তর্ভুক্ত। `docs/PHASE-2-RELEASE-NOTES-BN.md`-এ bilingual release summary ও measured scope আছে।
6. **Face / Plate Blur — release gate অক্ষত:** approved model provenance/license, representative regional benchmark, measured false-negative/false-positive thresholds, independent privacy review এবং user warning/review process পূর্ণ নয়; UI planned/disabled, endpoint deprecated validation-only।
7. **Account/backup — disabled:** আলাদা security design ও independent sign-off ছাড়া সক্রিয় নয়।

**ফেজ ২ local acceptance:** registry/i18n, shell, page-boot, OpenAPI schema, 51 unit/integration checks, real Chromium functional/accessibility/offline suite, optional measured editor benchmark, syntax sweep ও clean diff check পাস করতে হবে। এটি production deployment, physical-device, Firefox/Safari, screen-reader, independent security বা দীর্ঘমেয়াদি peak-RSS QA sign-off নয়। Gated features তাদের অনুমোদিত সীমায় অপরিবর্তিত থাকবে।

## ৪. তথ্যের উৎস ও সীমাবদ্ধতা

প্রাথমিক উৎস: `config/tools.json`, `public/*.html`, `public/tools/*.html`, `public/js/`, `server.js`, `scripts/`, `tests/`, `docs/PRIVACY-MODEL-VALIDATION.md`, `docs/FACE-BLUR-VALIDATION.md`। Registry status-কে tool availability-র উৎস ধরা হয়েছে; route থাকা মানেই public feature available—এমন নয়। Live production host বা বাস্তব user device এই audit-এ পরীক্ষা করা হয়নি।
