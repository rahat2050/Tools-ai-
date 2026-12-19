# Tools AI — সম্পূর্ণ অডিট রিপোর্ট (ঐতিহাসিক snapshot, ১১ ডিসেম্বর ২০২৬)

> **বর্তমান অবস্থা (১৪ ডিসেম্বর ২০২৬):** Face/Plate Blur-এর checksum-verified server prototype ও API/UI regression test আছে, কিন্তু registry-তে `planned` এবং public UI বন্ধ। LPD-YuNet representative German plate fixture-এ ৩টির ৩টিই miss করেছে; তাই এটি সাধারণ privacy protection হিসেবে প্রকাশ করা হচ্ছে না। বিস্তারিত `docs/PRIVACY-MODEL-VALIDATION.md`। নিচের রিপোর্টটি পুরোনো commit-এর findings। বর্তমান পেজ/tool inventory ও status-এর জন্য `docs/AUDIT-PLAN-BN-2026-12-16.md` দেখুন; এখানকার পুরোনো সংখ্যা বা findings বর্তমান bug তালিকা নয়।

**কী আউট হয়েছে:** পুরো সাইট (১৬টি পেজ, ২১টি JS মডিউল, সার্ভার, API, PWA, ডকুমেন্টেশন) স্ক্যান করা হয়েছে।
সার্ভার চালু করে প্রতিটি পেজ jsdom দিয়ে বুট করানো হয়েছে, প্রতিটি endpoint-এ লাইভ HTTP কল করা হয়েছে,
রেজিস্ট্রি↔UI↔i18n↔CSS মিলিয়ে দেখা হয়েছে।

**ফলাফল এক নজরে**

| | সংখ্যা |
|---|---|
| পাওয়া মোট সমস্যা | **৩৮** (মারাত্মক ১২ · গুরুতর ১৩ · সার্ভার/সার্ভিস ১৩) |
| এখন ঠিক করা হয়েছে (এই ব্র্যাঞ্চে) | **৩৮** — সব |
| বাকি ফিচার-ঘাটতি (নতুন কাজ) | **১৩** (সেকশন ৬) |
| একই কোড দুইবার (ডুপ্লিকেট) | ~৩৫ KB কপি-পেস্ট কোড, ৬ ধরনের ফাংশন ১০–১৩ বার |
| নতুন ফিচার/আপগ্রেড প্রস্তাব | **২৪টি**, ৪টি ধাপে সাজানো |

> নোট: নিচের সব সমস্যার নম্বর `docs/AUDIT.md`-এর সাথে মেলে (P0/P1 সেকশন)। কোডের রেফারেন্স
> দেওয়া আছে যেখানে দরকার, যাতে ভবিষ্যতে খুঁজে পাওয়া যায়।

---

## ১. সাইটে এখন কী কী আছে (সম্পূর্ণ তালিকা)

### ১.১ মূল কাঠামো

| স্তর | কী আছে |
|---|---|
| পেজ | `/` (ড্যাশবোর্ড), `/roadmap.html`, ১৪টি টুল পেজ `/tools/*.html` |
| সার্ভার | `server.js` — শূন্য npm ডিপেন্ডেন্সি Node HTTP সার্ভার (২,৩১৭ লাইন), static + model + inference + plugin API |
| রেজিস্ট্রি | `config/tools.json` — ১৪টি টুল, ৯৬টি সেটিং, প্রিসেট — UI/ড্যাশবোর্ড/ডকুমেন্টেশন সবার একক সত্য-উৎস |
| মডেল | ISNet-small (৪২ MB, ৩ ভাগে ভাগ করা, sha256 যাচাই), ESPCN ×4 upscaler (২৭৪ KB), YuNet ফেস-ডিটেক্টর **নেই** |
| রানটাইম | onnxruntime-web 1.31.1 (ব্রাউজারে WASM + সার্ভারে Node) — দুই জায়গায় দুই বান্ডল |
| PWA | service worker, manifest, icon, robots.txt, sitemap.xml |

### ১.২ ১৪টি টুল (রেজিস্ট্রি অনুযায়ী)

| # | টুল | ধরন | সেটিং | কোথায় চলে | অবস্থা |
|---|---|---|---|---|---|
| 1 | Background Remover (remove-bg) | AI সেগমেন্টেশন | ১২ | ব্রাউজার WASM / সার্ভার API | চালু |
| 2 | ID Photo Maker | cutout + কম্পোজিট | ৫ | ব্রাউজার | চালু |
| 3 | Image Upscaler | ESPCN ×4 | ১ | সার্ভার | চালু |
| 4 | Face / Plate Blur | ডিটেকশন + ব্লার | ৩ | সার্ভার | **planned / quality-gated** (বর্তমান prototype public নয়) |
| 5 | Image Compressor | canvas এনকোড | ৩ | ব্রাউজার | চালু |
| 6 | Grayscale Converter | luminance/চ্যানেল | ৫ | ব্রাউজার | চালু |
| 7 | Rotate / Flip | ট্রান্সফর্ম | ৫ | ব্রাউজার | চালু |
| 8 | Image Resizer | percent/width/exact | ৮ | ব্রাউজার | চালু |
| 9 | Image Crop | % স্লাইডার + অনুপাত | ৬ | ব্রাউজার | চালু |
| 10 | Color Adjust | brightness/contrast/saturation/hue | ৬ | ব্রাউজার | চালু |
| 11 | Image Filters | sepia/invert/gray/blur/sharpen/emboss | ৩ | ব্রাউজার | চালু |
| 12 | Text Overlay | টেক্সট + স্ট্রোক + পজিশন | ১৩ | ব্রাউজার | চালু |
| 13 | Border / Frame | বর্ডার + রেডিয়াস + ইনার | ৯ | ব্রাউজার | **আংশিক** (রেডিয়াস কাজ করে না) |
| 14 | Image Metadata | EXIF/GPS রিডার | ০ | ব্রাউজার | চালু |

### ১.৩ ক্রস-কাটিং ফিচার (সব পেজে)

- **ভাষা** EN ↔ বাংলা (৪২৭টি en কি, ৪৮৯টি bn কি), `localStorage`-এ সংরক্ষিত
- **থিম** light/dark, রিডিউস-মোশন সাপোর্ট
- **ড্যাশবোর্ড**: সার্চ, ফেভারিট (★), প্রতি-টুল enable/disable, প্রতি-টুল সেটিংস ড্রয়ার
- **গ্লোবাল সেটিংস drawer**: ভাষা, থিম, টেলিমেট্রি opt-in, মডেল ক্যাশে অন/অফ + ক্লিয়ার, সেটিংস export/import/reset, লোকাল অ্যাকাউন্ট (PBKDF2 + AES-GCM encrypted backup)
- **ইনপুট**: ড্র্যাগ-ড্রপ, ক্লিক, ক্লিপবোর্ড পেস্ট, `Ctrl+Enter` / `Ctrl+S`
- **ভিউ**: আগে/পরে তুলনা (slider), progress bar, status line, toast
- **ব্যাচ**: ১২টি পর্যন্ত ছবি, ক্রমিক প্রসেসিং, প্রতি-আইটেম স্ট্যাটাস, এক ক্লিকে ZIP
- **API**: `health`, `tools`, দুই মডেল ডাউনলোড, ৪টি inference endpoint, `fetch-image` (SSRF-গার্ডেড), plugin register/list/delete/run
- **নিরাপত্তা**: CSP, COOP/COEP, nosniff, path-traversal গার্ড, SSRF ব্লক, sha256 মডেল যাচাই
- **অফলাইন**: service worker shell precache + মডেল Cache API

---

## ২. যা ভাঙা ছিল — মারাত্মক (P0): পেজ খুললেই কাজ করত না

| # | সমস্যা | প্রভাব | অবস্থা |
|---|---|---|---|
| 1 | ৯টি টুল পেজে `renderControls()` ভুল ক্রমে ডাকা হচ্ছিল — `(schema, container, …)` বদলে আসল সিগনেচার `(container, schema, …)` | **TypeError “schema is not iterable”** → সেটিংস সাইডবার ফাঁকা, কোনো বাটনেই লিসেনার বসেনি, পুরো টুল অচল | ✅ ঠিক |
| 2 | ওই ৯টি ফাইলে `boot()` ফাংশন লেখা ছিল কিন্তু **কখনো ডাকা হয়নি** | প্রিভিউ/ইভেন্ট কিছুই ইনিশিয়ালাইজ হতো না | ✅ ঠিক |
| 3 | `filter.js`, `resize.js`-এ প্রসেসিং ফাংশনের নাম হয়ে গিয়েছিল DOM id-এর নামের সাথে (`function filter()`, `const resize`) | boot ঠিক হওয়ার পর `ReferenceError` | ✅ ঠিক |
| 4 | `crop.js`-এ পুরনো নাম `loadSettingsUI()`-এর দুটি কল রয়ে গিয়েছিল + অনস্তিত্বপূর্ণ এলিমেন্ট | boot মাঝপথে থেমে যেত, ব্যাচ প্যানেল কাজ করত না | ✅ ঠিক |
| 5 | `id-photo.html` ও `upscale.html`-এ inline `<script type="module">` — সাইটের নিজের CSP (`script-src 'self'`) সেটি **ব্লক** করে | এই দুটি পেজ ব্রাউজারে সম্পূর্ণ মৃত | ✅ ঠিক (আলাদা `/js/id-photo.js`, `/js/upscale.js`) |
| 6 | ওই স্ক্রিপ্টগুলো `loadI18n`, `setTheme`, `recordTelemetry` ইমপোর্ট করত — তিনটিই **export ছিল না** | মডিউল লোডই হতো না | ✅ ঠিক |
| 7 | `id-photo`-এ `const defaults = {}` কখনো ভরা হয়নি | `idType`/`bgColor` undefined → কম্পোজিট ভাঙত | ✅ ঠিক |
| 8 | `config/tools.json`-এ `id-photo` ও `upscale`-এ `page` ফিল্ড ছিল না | ড্যাশবোর্ডের “Open tool” বাটন `undefined` লিঙ্কে যেত | ✅ ঠিক |
| 9 | `crop.html`-এ `<div …>Aspect ratio presets</h2>` — ট্যাগ মিসম্যাচ | DOM ট্রি ভেঙে ব্যাচ প্যানেল রি-প্যারেন্ট হয়ে যেত | ✅ ঠিক |
| 10 | `controls.js`-এর toggle-এ `refs[s.key]` — `s` সেই স্কোপে নেই | প্রতিটি toggle কন্ট্রোল TypeError | ✅ ঠিক |
| 11 | `compress.js` ও `metadata.js` `loadFiles()` ডাকে, যা ওই ফাইলে **ছিলই না** | ফাইল ড্রপ করলেই crash | ✅ ঠিক |
| 12 | `face-blur.js` এমন id খুঁজত যা পেজে নেই | boot-এ exception | ✅ ঠিক (এখন quality-gate ব্যাজ দেখায়) |

**এর মানে:** আগের অবস্থায় ১৪টি টুলের মধ্যে মাত্র ৩টি (`remove-bg` + ওই দুটি inline পেজ, যা আবার CSP-তে ব্লকড) আসলে ব্যবহারযোগ্য ছিল। বাকি ১১টি পেজ খুললে ফাঁকা সাইডবার আর নীরব ব্যর্থতা।

---

## ৩. গুরুতর সমস্যা (P1): ভুল আউটপুট, ডেটা লস, ভুল ফাইল

| # | সমস্যা | প্রভাব | অবস্থা |
|---|---|---|---|
| 13 | ৯টি পেজে `document.getElementById('…').value` — এলিমেন্ট নেই | boot-এর শেষে exception, কনসোলে এরর | ✅ |
| 14 | `grayscale.js` ব্যাচে MIME `image/compress` (অবৈধ) ও ফাইলনেম `.compress` | ডাউনলোড করা ফাইল কোনো অ্যাপে খুলত না | ✅ |
| 15 | ৬টি টুলে JPEG বেছে নিলেও ডাউনলোড হতো `.png` নামে | ফাইল/ফরম্যাট অসঙ্গতি | ✅ |
| 16 | `border.js`, `text-overlay.js`-এ `s.rounded === 'true'` — কিন্তু স্কিমা আসল boolean রাখে | toggle কখনো কাজ করত না | ✅ |
| 17 | `id-photo` quality: ডিফল্ট `0.92`, min 0.5, max 1 — অথচ স্লাইডার ১০–১০০ | `toBlob` পেত `0.0092` → ছবি প্রায় ফাঁকা | ✅ |
| 18 | ড্যাশবোর্ড সেটিংস ড্রয়ারে টুল-ভিত্তিক ভ্যালু সেভ হতো, কিন্তু টুল পেজ তা পড়ত না (শুধু `remove-bg` পড়ত) | “সেটিংস বদলালাম, কিছুই হচ্ছে না” | ✅ |
| 19 | কোনো টুল পেজে `setLang()` চলত না | বাংলা মোডে স্ট্যাটিক লেখা ইংরেজিতেই থাকত | ✅ (`bootChrome()` + `sweepI18n()`) |
| 20 | কন্ট্রোল বদলালে শুধু status line বদলাত, toast/aria-live নেই | নীরব প্রতিক্রিয়া | ✅ `notifyStatus()` |
| 21 | CSS ভেরিয়েবল `--ok-fg`, `--err-fg`, `--warn-bg`, `--warn-fg`, `--muted-bg`, `--fg` — ৬ জায়গায় ব্যবহৃত, **কোথাও ডিফাইনড না** | রঙ কাজ করত না | ✅ |
| 22 | `GROUP_LABELS`-এ ১৪টির মধ্যে মাত্র ৩টি গ্রুপ | `compression`, `border`, `position` ইত্যাদি কাঁচা কী হিসেবে দেখাত | ✅ |
| 23 | বাংলা স্ট্রিং-এ Devanagari (`টেক্সট ওভারলेय`), `a11y.skip` বাংলা ব্লকে ইংরেজি | ভুল ভাষা | ✅ |
| 24 | `a11y.*`, `telemetry.*`, `acct.*` কী শুধু `*Bn` নামে ছিল | `t('a11y.skip')` ইংরেজিতে ফলব্যাক | ✅ (নরমালাইজ লুপ) |
| 25 | ১৪টি পেজে `meta description`/OG/manifest/icon/robots নেই | শেয়ারিং ও SEO অন্ধকারে | ✅ |

---

## ৪. সার্ভার/সার্ভিস সমস্যা

| # | সমস্যা | প্রভাব | অবস্থা |
|---|---|---|---|
| 26 | `decodeURIComponent(url.pathname)` try ব্লকের **বাইরে** | একটি `/%zz` রিকোয়েস্টেই **পুরো সার্ভার ক্র্যাশ** (লাইভ টেস্টে প্রসেস মরে গিয়েছিল) | ✅ → 400, সার্ভার বাঁচে |
| 27 | inference/write endpoint-এ কোনো rate limit নেই | সহজেই DoS/মেমরি শেষ | ✅ প্রতি-IP window (429) |
| 28 | plugin রেজিস্ট্রেশন শুধু মেমরিতে | রিস্টার্টে সব হারাত | ✅ `.cache/plugins.json` |
| 29 | ETag পাঠানো হতো কিন্তু `If-None-Match` কখনো মেলানো হতো না | প্রতিবার সব রিসোর্স নতুন করে ডাউনলোড | ✅ 304 |
| 30 | `/api/*`-এ অজানা মেথডে HTML 404, `OPTIONS` নেই | API ক্লায়েন্টের কাছে বিভ্রান্তিকর; CORS pre-flight ভাঙা | ✅ 405 JSON + 204 |
| 31 | `espcn_x4.onnx`-এর ETag ডাবল-এস্কেপড (`W/\"…\"`) | অবৈধ হেডার | ✅ |
| 32 | ভার্সন তিন জায়গায় তিনরকম: health `0.4.0`, package/registry `0.3.0`, ড্যাশবোর্ড pill `0.2.0` | বিভ্রান্তি | ✅ একক উৎস (`package.json`) |
| 33 | `INFER_TIMEOUT_MS` ঘোষিত কিন্তু **অব্যবহৃত** | আটকে থাকা inference চিরকাল কিউ দখল রাখত | ✅ 504 সহ টাইমআউট |
| 34 | plugin API সম্পূর্ণ unauthenticated — যে কেউ প্লাগিন রেজিস্টার করতে পারত (লাইভ টেস্টে `{"ok":true}`) | নিরাপত্তা ঝুঁকি | ✅ admin key / লোকাল-অনলি |
| 35 | `.gitignore`-এ শেষ নিউলাইন নেই, `.dockerignore`-এ `docs` বাদ | `.DS_Store` গ্লব ভাঙা, Docker ইমেজে অপ্রয়োজনীয় ফাইল | ✅ |
| 36 | gzip/compression নেই | টেক্সট অ্যাসেট ~৭০% বড় | ✅ gzip + `Vary` |
| 37 | `/js/app.js`, `/favicon.ico`, `/sitemap.xml` → 404 | ভাঙা লিঙ্ক/অনুপস্থিত SEO | ✅ sitemap যোগ, favicon `/icon.svg` |
| 38 | ব্যাচ কার্ড/metadata grid-এর ক্লাস CSS-এ ছিলই না (`.batch-item` vs `.bitem`) | ব্যাচ ও মেটাডেটা UI স্টাইলহীন | ✅ |

---

## ৫. একই জিনিস দুইবার (ডুপ্লিকেশন)

| জিনিস | কতবার | মাপ |
|---|---|---|
| `function toast(` | ১৩ | ~৬ KB |
| `function setStatus(` | ১২ | একই রকম |
| `function setProgress(` | ১২ | |
| `function formatBytes(` | ১০ | ~৩ KB |
| `function download()` | ১০ | ~৪ KB |
| `async function loadFile(` | ১৩ | ~৯ KB |
| `sweepI18n()` + `bootChrome()` (এই কাজে যোগ হয়েছে) | ১২ | ~১৩ KB |
| **মোট কপি-পেস্ট** | | **≈ ৩৫ KB** |
| পুরো `<header>/<footer>/<dropzone>/<tool-layout>` শেল | ১২ পেজ | ~৬০ লাইন × ১২ |
| mime/extension অনুমান (`format === 'webp' ? …`) | ১৬ | |
| `state.settings = {…}` ডিফল্ট | ১২ | রেজিস্ট্রি থেকে সরে যায় |
| `docs/IMPROVEMENTS.md`-এ ৩২/৩৩ নম্বর দুইবার, ২১→২৭ লাফ | ২ | |
| রোডম্যাপে shipped কাজ “in progress” হিসেবে | ২ সেকশন | |

**কেন গুরুত্বপূর্ণ:** এই ডুপ্লিকেশনের কারণেই অডিটে পাওয়া বাগগুলো ১২ বার আলাদা করে ঠিক করতে হয়েছে, আর এখনো কিছু জায়গায় ফিক্স বাকি (নিচে দেখুন)।

---

## ৬. যা নেই (missing)

1. **Face/Plate Blur-এর বিস্তৃত detector coverage** — বর্তমান YuNet prototype ও endpoint আছে, কিন্তু representative German plate fixture-এ miss হওয়ায় public upload এখনো quality-gated।
2. **Border টুলে রেডিয়াস/রাউন্ডেড কর্নার** — সেটিং আছে, আঁকা হয় না (কোডে `// FEATURE GAP`)।
3. **সেটিংস ড্রয়ারের মান সব টুলে কাজ করছে না** — এখনো `remove-bg`-ই একমাত্র পূর্ণ।
4. **`/api/docs` বা OpenAPI** — API শুধু README টেবিলে।
5. **টেস্ট**: কোনো unit test নেই; এই কাজে যোগ হয়েছে registry-invariant + ১৬-পেজ boot harness।
6. **`/api/metrics`** (Prometheus) — নেই।
7. **সার্ভার-সাইড ক্যাশ বাস্টিং/asset fingerprinting** — `?v=` ছাড়া।
8. **EXIF auto-orient** — ফোনের ঘোরানো ছবি উল্টো আসে।
9. **Convert / PDF↔image** — এই audited snapshot-এর পরে validated browser-only converter যোগ হয়েছে; image/PDF content browser ছেড়ে যায় না।
10. **WebGPU** execution provider — বড় ছবিতে ৫–১০× গতি।
11. **i18n ফাইল বিভাজন** — ৯৮৪ লাইন এক ফাইলে, ১৫৮টি অব্যবহৃত key।
12. **`<html lang>` ব্যাজ/`dir`** — RTL ভবিষ্যতের জন্য প্রস্তুতি নেই (বাংলার জন্য দরকার নেই, তবে আরবি যোগ করলে লাগবে)।
13. **টুল পেজে skeleton/error boundary** — ব্যর্থতা শুধু toast-এ।

---

## ৭. যা অপ্রয়োজনীয় (unnecessary)

| জিনিস | কেন |
|---|---|
| `public/js/app.js` রেফারেন্স (এখন 404, কেউ লোড করে না) | মৃত রেফারেন্স |
| `i18n.js`-এ ১৫৮টি ব্যবহৃত-না-হওয়া key | ফাইল ভারী করে, রক্ষণাবেক্ষণ কঠিন |
| `border.js`-এ `radius` (কাজ করে না) | ব্যবহারকারীকে ঠকায় — লুকানো বা বাস্তবায়ন দরকার |
| `face-blur`-এর `detectPlates` prototype | detector আছে, কিন্তু regional coverage প্রমাণিত নয়; তাই public UI quality-gated |
| দুই জায়গায় onnxruntime বান্ডল (`public/vendor` + `vendor/`) | ~২০ MB পুনরাবৃত্তি (একটা ব্রাউজার, একটা নোড — তবে ডকুমেন্ট করা দরকার) |
| `docs/IMPROVEMENTS.md`-এ ডুপ্লিকেট রো ও ভুল নম্বর | আস্থা নষ্ট করে |
| রোডম্যাপে “Later” সেকশনে ১৫টি shipped আইটেম | বাস্তবতার সাথে মেলে না |

---

## ৮. কী ঠিক আছে (ভাঙবেন না)

- মডেল অ্যাসেম্বলি + sha256 + `.cache` warm start; বড় ছবির জন্য 40 MP single-pass → 160 MP tiled inference, seam blend সহ।
- SSRF গার্ড: `127.0.0.1`, `169.254.169.254` লাইভ টেস্টে ব্লকড; redirect পুনরায় যাচাই; ২০ MB ক্যাপ।
- নিরাপত্তা হেডার প্রতিটি রেসপন্সে; path-traversal ব্লক; **শূন্য npm ডিপেন্ডেন্সি**।
- `scripts/smoke.mjs` — আসল inference চালিয়ে PASS/FAIL দেয় (subject mean 0.956 vs background 0.159)।
- রেসপন্সে ধারাবাহিক JSON error, structured log।

---

## ৯. আপগ্রেড রোডম্যাপ — কীভাবে এটিকে সত্যিই আধুনিক “সেরা” সাইট বানানো যায়

### ধাপ ১ — ভিত্তি (১–২ সপ্তাহ) — “কোনো পেজ ভাঙা থাকবে না”
1. **`ui.js` বের করা** — toast/setStatus/setProgress/formatBytes/download/loadFile/bootChrome এক জায়গায়। ৩৫ KB ডুপ্লিকেশন শেষ, ভবিষ্যতের প্রতিটি ফিক্স একবার।
2. **এক টুল-শেল** — `tool-page.js` + `config/tools.json` থেকে রেন্ডার; ১২টি কপি করা HTML শেষ।
3. **সব টুলে ড্রয়ার-সেটিংস সংযোগ** (`store.effectiveSettings()` ইতিমধ্যে আছে, বাকি টুলে বসানো)।
4. **CI-তে এই boot harness** — ইতিমধ্যে যোগ হয়েছে (`npm run check:pages`); malformed URL + 405 + 304 টেস্টও যোগ করা।
5. **Border রেডিয়াস + ইনার বর্ডার বাস্তবায়ন**, নয়তো সেটিং লুকানো।

### ধাপ ২ — ক্ষমতা (২–৪ সপ্তাহ) — “যা দরকার তাই আছে”
6. **Face/Plate Blur-এর regional detector coverage** মাপা, অনুমোদিত replacement/scoped model এবং independent privacy review সম্পন্ন করা।
7. **Convert/tool-15 ও PDF↔image** — validated Phase 3 subset-এ যোগ হয়েছে; supported image conversion ও PDF rasterization browser-local থাকে।
8. **EXIF auto-orient** (`createImageBitmap(f, {imageOrientation:'from-image'})`)।
9. **সব টুলে ব্যাচ** (এখন ৯টিতে) + একাধিক ফাইল → এক ZIP।
10. **“সাম্প্রতিক ফাইল”** ড্যাশবোর্ডে (IndexedDB, কেবল থাম্বনেইল, কখনো আপলোড নয়)।

### ধাপ ৩ — গতি ও গুণমান (২–৩ সপ্তাহ)
11. **WebGPU EP** + WASM ফলব্যাক।
12. **per-tool code splitting** — প্রথম ভিজিটে শুধু ড্যাশবোর্ড, টুল খুললে তার মডিউল।
13. **asset fingerprinting** + `Cache-Control: immutable` (ইতিমধ্যে vendor-এ আছে, বাকিগুলোতে দরকার)।
14. **মডেল মেমরি** — `Buffer` + ডিস্ক কপি দুইবার নয়; `sendFile`/stream।
15. **`web-vitals` মাপ** (নিজের মেট্রিক, কেবল opt-in টেলিমেট্রিতে)।

### ধাপ ৪ — প্ল্যাটফর্ম ও আস্থা (চলমান)
16. **আসল auth** plugin রেজিস্ট্রেশনে (admin key ইতিমধ্যে যোগ হয়েছে — এখন UI) + plugin sandbox।
17. **`/api/metrics`** + request-id লগ; Docker Compose উদাহরণ।
18. **OpenAPI ফাইল + `/api/docs`**।
19. **i18n per-locale JSON** + CI completeness gate (এখন invariant স্ক্রিপ্টে আছে)।
20. **সব টুলে Persian/Arabic-রেডি `dir` সাপোর্ট** যোগ করার প্রস্তুতি।
21. **প্রি-রেন্ডারড OG ছবি** প্রতি টুলে (social শেয়ারিং)।
22. **Lighthouse CI** + a11y audit automation।
23. **লোকাল-ফার্স্ট অ্যাকাউন্ট** (এখন PBKDF2+AES-GCM আছে) → ঐচ্ছিক E2E sync (সার্ভারে শুধু এনক্রিপ্টেড ব্লব)।
24. **মার্কেটিং-রেডি হোম**: এক লাইনে “কী করতে চান?” — টাস্ক-ভিত্তিক প্রবেশ (রিমুভ ব্যাকগ্রাউন্ড / পাসপোর্ট ছবি / ছোট করা)।

---

## ১০. এই রিপোর্টের পর কী বদলেছে (সংক্ষেপে)

`docs/AUDIT.md` = সমস্যার তালিকা · `docs/IMPROVEMENTS.md` = এই কাজে ঠিক করা ১১টি নতুন আইটেম (৩৭–৪৭) + পরবর্তী ১৭টি (৪৮–৬৪) ·
`README.md` = নতুন চেক কমান্ড ও API · CI = syntax + registry-invariant + model smoke + ১৬-পেজ boot ·
`npm run check` / `npm run check:pages` / `npm run smoke` = লোকালি সব যাচাই।

**যাচাই ফল:** ১৬/১৬ পেজ কনসোল এরর ছাড়া বুট করে, `check-registry` PASS (রেজিস্ট্রি + i18n + import),
`smoke` PASS (মডেল + আসল inference), সার্ভার 400/404/405/429/304 কেসে সঠিক উত্তর দেয় এবং ম্যালফর্মড
ইউআরএলেও বাঁচে।
