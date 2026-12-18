# Tools AI — সম্পূর্ণ পেজ তালিকা, বর্তমান অবস্থা-স্ক্যান ও ৩-ফেজ পরিকল্পনা

**তারিখ:** ১৬ ডিসেম্বর ২০২৬ · **স্ক্যান করা কমিট:** `eda0498` (main) · **শাখা:** `arena/97e8ae94-tools-ai`
**অবস্থা (১৭ ডিসেম্বর ২০২৬):** ✅ **ফেজ ১ সম্পন্ন** — সব সংশোধন প্রয়োগ, নতুন CI গেট চালু, সব টেস্ট পাস (৪১/৪১ regression, ১৬-পেজ boot, পূর্ণ Chromium suite), PR #১০ বন্ধ। বিস্তারিত `docs/IMPLEMENTATION-PROGRESS-BN.md`-এর "ফেজ ১" অনুচ্ছেদে। ফেজ ২ শুরু হবে আপনার অনুমতি পাওয়ার পরে।

---

## ১. ওয়েবসাইটের সব পেইজের তালিকা (১৬টি HTML পেজ)

### মূল পেজ (২)

| # | পাথ | পেইজ | স্ক্রিপ্ট | কাজ | অবস্থা (আজ যাচাইকৃত) |
|---|-----|-------|-----------|-----|------------------------|
| ১ | `/` | হোম / ড্যাশবোর্ড (`index.html`) | `dashboard.js` | ১৪টি টুলের কার্ড, সার্চ, ফেভারিট, গ্লোবাল সেটিংস, থিম/ভাষা | ✅ 200, বুট পাস, og-ট্যাগ নেই |
| ২ | `/roadmap.html` | রোডম্যাপ | `roadmap.js` | Shipped / Next / Later ফিচার তালিকা | ✅ 200, বুট পাস; আইটেমগুলো শুধু ইংরেজি (৪৪টি আইটেমে মাত্র ১২টি `data-i18n`) |

### টুল পেজ (১৪) — `public/tools/<id>.html`

| # | ID | পেইজ | ধরন | প্রসেসিং | Batch | অবস্থা |
|---|----|-------|------|----------|-------|--------|
| ৩ | `remove-bg` | Background Remover | AI | ব্রাউজার WASM + সার্ভার (ISNet-small) | ✅ | available |
| ৪ | `id-photo` | ID Photo Maker | AI | সার্ভার API (remove-bg ধাপ + কম্পোজিট) | ❌ | available |
| ৫ | `upscale` | Image Upscaler | AI | সার্ভার API (ESPCN ৪× tile) | ❌ | available |
| ৬ | `face-blur` | Face / Plate Blur | AI | ডিটেক্টর নেই; endpoint 501 | ❌ | **planned (নিষ্ক্রিয়)** |
| ৭ | `compress` | Image Compressor | ক্লায়েন্ট | ক্যানভাস JPEG/WebP | ✅ | available |
| ৮ | `grayscale` | Grayscale Converter | ক্লায়েন্ট | ৬টি মোড | ✅ | available |
| ৯ | `rotate` | Rotate / Flip | ক্লায়েন্ট | কোণ + ফ্লিপ | ✅ | available |
| ১০ | `resize` | Image Resizer | ক্লায়েন্ট | % / width / height / exact | ✅ | available |
| ১১ | `crop` | Image Crop | ক্লায়েন্ট | স্লাইডার + ৪টি aspect preset | ✅ | available |
| ১২ | `adjust` | Color Adjust | ক্লায়েন্ট | brightness/contrast/saturation/hue | ✅ | available |
| ১৩ | `filter` | Image Filters | ক্লায়েন্ট | ৬টি ফিল্টার | ✅ | available |
| ১৪ | `text-overlay` | Text Overlay | ক্লায়েন্ট | টেক্সট/স্ট্রোক/পজিশন | ✅ | available |
| ১৫ | `border` | Border / Frame | ক্লায়েন্ট | বর্ডার/রাউন্ডেড/ইনার | ✅ | available |
| ১৬ | `metadata` | Image Metadata | ক্লায়েন্ট | EXIF/PNG/WebP পাঠক | ✅ (নিজস্ব প্যানেল) | available |

**গণনা:** ১৪ টুল (১৩ available + ১ planned) · ৭৯টি settings · ৪টি preset (remove-bg) · ১৬ পেইজেই footer + আলাদা `<title>` + meta description আছে (সব 200)।

### পেজ নয় এমন রুট

| রুট | কাজ | অবস্থা |
|------|-----|--------|
| `GET /api/health`, `GET /api/tools` | হেলথ + রেজিস্ট্রি (১৪ টুল) | ✅ কাজ করে |
| `POST /api/infer/remove-bg` (+ `/batch`, `/upscale`, `/fetch-image`, plugins) | ইনফারেন্স API | ✅; `face-blur` → 501 (সঠিক) |
| `GET /v1/isnet-small.onnx`, `/v1/espcn_x4.onnx` | মডেল (sha256-verified) | ✅ |
| `/robots.txt` | ক্রল নীতি | ✅; `PUBLIC_ORIGIN` থাকলে sitemap link যোগ করে |
| `/sitemap.xml` | সাইটম্যাপ | ⚠️ `PUBLIC_ORIGIN` ছাড়া 503 (নকশা অনুযায়ী); সেট করলে ১৫টি URL সঠিক |
| `/manifest.webmanifest`, `/icon.svg`, `/sw.js` | PWA | ✅; SW shell-এ কোনো ডুপ্লিকেট নেই |
| `/css/*`, `/js/*`, `/vendor/*` | স্ট্যাটিক | ✅ |
| অচেনা পাথ | 404 | ⚠️ কাজ করে কিন্তু অস্টাইলড খালি HTML (সাইট চ্রোম/ভাষা নেই) |

---

## ২. বর্তমান অবস্থার স্ক্যান ফলাফল (আজ সত্যিকারে চালানো)

| যাচাই | ফলাফল |
|-------|--------|
| `node scripts/check-registry.mjs` | ✅ PASS |
| `npm test` (৪১টি রিগ্রেশন টেস্ট, Node 22) | ✅ 41/41 PASS |
| `check-pages.mjs` (১৬ পেইজের jsdom বুট) | ✅ PASS — কোনো console error নেই |
| `npm run test:browser` (আসল Chromium: axe, pixel, offline, ONNX, batch, upscale, ID photo) | ✅ সব ১১টি স্যুট PASS |
| ১৬ পেইজ + robots/manifest/icon/SW HTTP status | ✅ সব 200 |
| সিকিউরিটি হেডার (COOP/COEP, CSP, nosniff, Referrer-Policy, Permissions-Policy) | ✅ উপস্থিত |
| `/api/health`, `/api/tools` (১৪ টুল), face-blur 501, অচেনা API 404 | ✅ সঠিক |
| `PUBLIC_ORIGIN` দিয়ে sitemap + robots | ✅ সঠিক ডোমেইনে তৈরি (পরীক্ষিত) |
| GitHub CI (main) | ✅ সবুজ (২ দিন আগে) |
| খোলা PR #13 (`arena/244203d9`) | ⚠️ browser job fail (সেই শাখার WIP — আমাদের শাখা নয়) |
| খোলা PR #10 (`arena/94f398ef`) | ⚠️ ১১ ডিসেম্বর থেকে খোলা (সম্ভাব্য পুরনো) |

**সারকথা:** আগের অডিটের (২০২৬-১১/১২) সব P0/P1 বাগ সংশোধিত ও টেস্ট-প্রমাণিত। অ্যাকাউন্ট/ব্যাকআপ নিরাপদে বন্ধ, face-blur স্পষ্টভাবে planned, plugin-লেখা admin-key দিয়ে বন্ধ। বর্তমানে কোনো P0/P1 বাগ নেই — যা আছে তা মূলত ভাষা/i18n, SEO ও রক্ষণাবেক্ষণ-স্তরের (P2–P4)।

---

## ৩. পাওয়া সমস্যা ও প্রস্তাবিত পরিবর্তন — সাইড-বাই-সাইড

| # | অগ্রাধিকার | সমস্যা (প্রমাণসহ) | বর্তমান অবস্থা | কী পরিবর্তন করা হবে |
|---|-----------|--------------------|-----------------|----------------------|
| ১ | P2 | **বাংলায় অনুবাদ ঘাটতি** — ব্যবহৃত ৫টি কী-তে BN অনুবাদ নেই: `cc.batch.title/runAll/zip`, `status.idle`, `status.error` | কম্প্রেসের ব্যাচ প্যানেল + **সব এডিটরের স্ট্যাটাস লাইন** বাংলা মোডেও ইংরেজি দেখায় ("Ready.", "Batch queue", "Run all") | BN dict-এ ৫টি কী যোগ + নিচের #৬ গেট দিয়ে ভবিষ্যতে রোধ |
| ২ | P2 | **বাংলা টাইপো** — i18n.js-এ "টেক্সত"×৪ (`to.applying` ইউজার-দৃশ্যমান), "নিখিল মাত্রা", "মোড়ে"; tools.json crop-এর বাম হিন্ট "**বন** ডান প্রান্ত (%)" | ভুল বানান বাংলা UI-তে দৃশ্যমান | "টেক্সট", "নির্দিষ্ট মাত্রা", "মোডে", "বাম প্রান্ত (%)" — সব সংশোধন + নতুন টাইপো-স্ক্যান টেস্ট |
| ৩ | P2 | **২২টি hardcoded ইংরেজি toast** (১৩টি JS ফাইল) — যেমন "Image encoding failed", "Failed to load tool" | বাংলা মোডেও ইংরেজি এরর বার্তা | i18n key-এ রূপান্তর + `check-registry`-তে নতুন invariant |
| ৪ | P2 | **CI গেটের ফাঁক** — `check-registry` শুধু দেখে কী-টি i18n.js-র **কোথাও** আছে; প্রতি-লোকেল (EN/BN প্রত্যেকে) আছে কিনা দেখে না; `notifyStatus(`/`toast(` স্ক্যান করে না | #১ ও #৩ ধরার পরেও CI সবুজ থাকত | per-locale যাচাই + `notifyStatus`/`toast` স্ক্যান যোগ (ফলে #১–#৩ ধরার নিশ্চয়তা) |
| ৫ | P3 | EN dict-এ বাংলা টেক্সট: `telemetry.title` = 'পারফরম্যান্স টেলিমেট্রি' (এটি কাজে অব্যবহৃত dead key) | ভুল লোকেল স্ট্রিং | সংশোধন বা মুছে ফেলা (#৮-এর সঙ্গে) |
| ৬ | P3 | **~১৮০টি অব্যবহৃত i18n key** (স্কিমা-ড্রিভেন UI-তে যাদের স্থান নেই — `gs.*`, `rs.*`, `cr.*` ইত্যাদি) | i18n.js ১০০০+ লাইনের বোঝা; ভুল ধারণা তৈরি করে | পরিষ্কার + per-locale JSON-এ ভাগ (#৬২) — ফলে নতুন key যোগ করাও সহজ |
| ৭ | P3 | `index.html`-এ og/twitter ট্যাগ **নেই**, `<title>` শুধু "Tools AI"; বাকি ১৫ পেইজে og আছে | শেয়ার/SEO অসম্পূর্ণ | বর্ণনামূলক title + og/twitter যোগ (রেজিস্ট্রি থেকে তৈরি, বাকি পেজের মতো) |
| ৮ | P3 | `roadmap.html`-এর ৪৪টি আইটেম শুধু ইংরেজি (১২টি `data-i18n` কী) | বাংলা ব্যবহারকারী ইংরেজি রোডম্যাপ পড়েন | আইটেমগুলোতে কী/সোর্স-ভিত্তিক অনুবাদ বা কমপক্ষে গুরুত্বপূর্ণ অংশে বাংলা |
| ৯ | P3 | `config/tools.json`-এর `models`-এ শুধু `isnet-small`; টুলগুলো `espcn-x4`/`yunet` রেফার করে যা শুধু `v1/manifest.json`-এ — **দ্বৈত উৎস**; `yunet.onnx` ফাইল নেই (স্বীকৃত) | `/api/tools` consumer মডেল রেফারেন্স সমাধান করতে পারে না; দুই ফাইল মিলিয়ে রাখা যায় | এক উৎসে আনা বা চেকার দিয়ে দুই ফাইলের মিল নিশ্চিত করা |
| ১০ | P2 (deploy) | `PUBLIC_ORIGIN` ছাড়া `/sitemap.xml` → 503 ও robots-এ sitemap link নেই | কোড সঠিক, কিন্তু deploy চেকলিস্টে না থাকলে SEO মিস | deploy docs/checklist-এ বাধ্যতামূলক ধাপ; (কোনো কোড পরিবর্তন নয়) |
| ১১ | P4 | 404 পেজ অস্টাইলড খালি HTML | দৃশ্যে অপেশাদার | সাইট শেলসহ styled, i18n 404 পেজ |
| ১২ | P4 | ডকুমেন্ট ও পুরনো প্ল্যান হালনাগাদ নয় — IMPROVEMENTS #৫০ (border pixel test) আসলে ship হয়ে গেছে; রোডম্যাপে CI-র বর্ণনা অসম্পূর্ণ; PR #১০ পুরনো | ভুল ধারণা | ডক-সিঙ্ক + PR #১০ নিয়ে সিদ্ধান্ত (merge/close) |
| ১৩ | P3 | PR #১৩-এর browser CI fail — সেই শাখার কাজ (face-blur/EXIF) অসম্পূর্ণ ছাড়া merge করা যাবে না | main সবুজ, PR #১৩ লাল | ওই PR-এর ব্যর্থতার কারণ সংশোধন করা (আমাদের কাজের অংশ নয়, তবে নজর রাখব) |

---

## ৪. আরও কী কী ভালো হতে পারে — সাইড-বাই-সাইড

| # | বিষয় | এখন যা আছে | কী যোগ/পরিবর্তন হলে ভালো হবে |
|---|-------|-------------|-------------------------------|
| ১ | **Face / Plate Blur** | planned; run বোতাম ও কন্ট্রোল নিষ্ক্রিয়; endpoint 501; `yunet.onnx` নেই; ডিটেক্টর নেই | পূর্ণ ইমপ্লিমেন্ট: ডিটেক্টর + লাইসেন্স + টেস্ট ডেটাসেট + privacy review → তারপর `available` (#৪৮) |
| ২ | **নতুন টুল: Convert/PDF** | PNG↔JPEG↔WebP শুধু প্রতিটি টুলের ভেতরে; AVIF/PDF নেই | আলাদা "Convert" টুল (format ↔) ও PDF↔image — সবচেয়ে বেশি চাহিদার (#৪৯) |
| ৩ | **কোড ডুপ্লিকেশন** | ১২টি পেজে `toast/setStatus/setProgress/formatBytes/download/loadFile` কপি-পেস্ট (~১৩ KB); header/dropzone/footer markup পুনরাবৃত্ত | একটি `ui.js` + একটি শেয়ারড tool-shell — এক জায়গায় ফিক্স = সব পেজে (#৫৩, #৫৪) |
| ৪ | **Batch** | ১১/১৪ টুলে batch আছে; `id-photo`, `upscale`-এ নেই (face-blur planned) | id-photo ও upscale-এ batch যোগ (#৫৯) |
| ৫ | **ছবি উল্টে আসা** | EXIF auto-orient নেই — ফোনের ছবি ঘুরে থাকতে পারে | `createImageBitmap(..., {imageOrientation:'from-image'})` (#৫২) — PR #১৩ চেষ্টা করছে, সেটির ফল দেখব |
| ৬ | **এডিটর অভিজ্ঞতা** | আলাদা পেজ-পার-টুল; ক্রপ স্লাইডার-ভিত্তিক (ড্র্যাগ নেই); undo/redo নেই; সব টুলে before/after নেই | ইন্টারঅ্যাক্টিভ ড্র্যাগ ক্রপ, undo/redo, সর্বজনীন before/after slider (#৮ পর্যালোচনা) |
| ৭ | **গতি** | gzip/ETag আছে; JS বা মডেল lazy-load নেই | pre-compressed অ্যাসেট + per-tool module lazy-load (~৪০% ছোট JS, #৫৫); WebGPU fallback (#৫৬) |
| ৮ | **নিরাপত্তা পাতা** | privacy/FAQ/About পেজ নেই (`nav.about` key আছে কিন্তু পেজ নেই) | Privacy notice (কোথায় ছবি যায়), FAQ, About পেজ — আস্থা বাড়ায় |
| ৯ | **API ডকুমেন্টেশন** | README-এ হাতে-লেখা টেবিল | `/api/docs` + OpenAPI ফাইল (auto-generated, #৬৩); `/api/metrics` (#৬৪) |
| ১০ | **Accessibility** | axe automated pass (৩২০px, light/dark); skip-link/ARIA আছে | WCAG 2.2 AA স্বাধীন অডিট + screen-reader টেস্ট (#২৬) — axe pass মানে compliance নয় |
| ১১ | **লোডিং/এরর** | একটিমাত্র toast; "Failed to load tool" আগে অদৃশ্য ছিল | প্রতি পেজে skeleton/loading state + স্পষ্ট error boundary (#৬১) |
| ১২ | **অ্যাকাউন্ট/সিঙ্ক** | নিরাপদে বন্ধ (crypto সমস্যার জন্য); সাধারণ JSON export অ্যানক্রিপ্টেড | নিরাপদ crypto নকশা + স্বাধীন review-এর পর পুনরায় চালু (#২৩) — তার আগে নয় |
| ১৩ | **সাম্প্রতিক ফাইল/ইউজার লুপ** | প্রতিবার নতুন আপলোড | ড্যাশবোর্ডে "recent files" থাম্বনেইল + একাধিক ফাইল → এক ZIP (#৬০) |

---

## ৫. সম্পূর্ণ প্ল্যান — মাত্র ৩টি ফেজ

> নিয়ম: এক ফেজ শেষ → যাচাই → আপনার অনুমতি → পরবর্তী ফেজ। কোনো ফেজের কাজ শুরু হবে না অনুমতি ছাড়া।

### 🟦 ফেজ ১ — সংশোধন ও সত্যতা (ঠিক করা, কাঠামো অপরিবর্তিত) — ✅ সম্পন্ন (২০২৬-১২-১৭)
*লক্ষ্য: বাংলা UI-র সব দৃশ্যমান ত্রুটি দূর + ভবিষ্যতে আর না ফেরার CI গেট। ঝুঁকিহীন, ছোট পরিবর্তন।*

| কাজ | ডিটেইল | শেষ হলে যা যাচাই হবে |
|-----|---------|------------------------|
| ১.১ BN অনুবাদ ঘাটতি (#১) | `cc.batch.title/runAll/zip`, `status.idle`, `status.error` — BN dict-এ যোগ | বাংলা মোডে কম্প্রেস ব্যাচ প্যানেল ও স্ট্যাটাস লাইন বাংলায় |
| ১.২ বাংলা টাইপো (#২) | "টেক্সত"→"টেক্সট" (৪ জায়গা), "নিখিল মাত্রা"→"নির্দিষ্ট মাত্রা", "মোড়ে"→"মোডে", tools.json "বন ডান প্রান্ত"→"বাম প্রান্ত" | টাইপো-স্ক্যান grep + রেজিস্ট্রি চেক |
| ১.৩ Hardcoded toast (#৩) | ২২টি ইংরেজি এরর বার্তা i18n key-এ + BN অনুবাদ | বাংলা মোডে এরর টোস্ট বাংলায় |
| ১.৪ CI গেট শক্তিশালী (#৪) | `check-registry`: per-locale যাচাই + `notifyStatus`/`toast` স্ক্যান + নতুন key-গুলো দুই লোকেলে বাধ্যতামূলক | ইচ্ছাকৃতভাবে একটি BN key মুছে CI লাল হয় (নিশ্চয়তা) |
| ১.৫ EN dict ত্রুটি (#৫) | `telemetry.title` বাংলা টেক্সট সংশোধন/অপসারণ | per-locale চেক পাস |
| ১.৬ SEO og/twitter (#৭) | `index.html`-এ বর্ণনামূলক title + og/twitter ট্যাগ (বাকি পেজের ধাঁচে) | সোর্স যাচাই + শেয়ার প্রিভিউ |
| ১.৭ ডক-সিঙ্ক (#১২) | IMPROVEMENTS/রোডম্যাপে পুরনো এন্ট্রি হালনাগাদ; PR #১০ নিয়ে সিদ্ধান্ত | ডক পড়লে বর্তমান অবস্থা মেলে |

**ফেজ ১ শর্ত:** `check-registry` (নতুন গেটসহ), `npm test`, `check:pages`, `test:browser` — চারটেই পাস + বাংলা মোডে হাতে-করে দৃশ্যমান যাচাই।

### 🟨 ফেজ ২ — মান, গঠন ও দৈনন্দিন অভিজ্ঞতা (dedup + UX polish)
*লক্ষ্য: একই বাগ আর ১২ জায়গায় না করতে হোক; বাংলা/গতি/অ্যাক্সেসিবিলিটি চরম পর্যায়ে।*

| কাজ | ডিটেইল | শেষ হলে যা যাচাই হবে |
|-----|---------|------------------------|
| ২.১ i18n পুনর্গঠন (#৬) ✅ | per-locale module, মৃত key অপসারণ, নতুন dead-key/indirect-use gate এবং bilingual data-driven roadmap | EN/BN-এ বর্তমানে ৩১৭টি সমান key; ৫৩টি roadmap item দুই locale-এ |
| ২.২ Shared `ui.js` (#৩) ✅ | ১১ editor-এ `toast/setStatus/setProgress/formatBytes/sweepI18n/bootChrome` shared; `download/loadFile` per-tool রাখা | ৪১ regression + পূর্ণ Chromium suite পাস; common helpers-এর duplicate অপসারিত |
| ২.৩ Shell consistency (#৩) ✅ | ১৭ পেজে shared landmark/nav/footer ও static English fallback checker; কিছু বাস্তব drift সংশোধন। এক template-এ পেজ একীভূত করা আলাদা backlog | CI checker, ১৭-পেজ boot ও Chromium/axe suite পাস |
| ২.৪ Batch: id-photo, upscale (#৪) ✅ | shared batch module, multi-select, per-file status, consent-protected sequential inference, ZIP | দুটো tool-এই Chromium batch/ZIP test পাস |
| ২.৫ Loading/error states (#১১) ✅ | settings/card skeleton ও localized runtime error boundary | skeleton completion + synthetic uncaught error alert browser test পাস |
| ২.৬ styled 404 (#১১ তালিকার #১১) ✅ | bilingual branded page; server missing static routes-এ 404 status বজায় | HTTP/HEAD 404, API JSON semantics, page boot ও axe যাচাই |
| ২.৭ গতি (#৭) ✅ (সীমিত) | বিদ্যমান on-demand gzip-এ `.mjs` যোগ; lazy-loaded ORT bundle যাচাই। Precompressed assets/lazy-load redesign বা ৪০% সাশ্রয়ের দাবি নয় | HTTP gzip header/ratio test + সব suite পাস |
| ২.৮ ডক/PR পরিষ্কার (#১২, #১৩) ✅ (রিপোর্টসহ) | PR #১৩ ইতিমধ্যে merged; run 49915064023-এর browser check failed, rerun GitHub-এ blocked (“workflow file may be broken”). বর্তমান branch-এর local Chromium suite পাস; remote ওই run সবুজ বলে দাবি নয় | docs/backlog সিঙ্ক; বর্তমান branch-এ commit/push/CI watch বাকি |
| ২.৯ Roadmap EN/BN ✅ | ৫৩টি item-সহ সমগঠন locale data, dynamic rendering এবং structure/script gate | ইংরেজি/বাংলা toggle-এ item count ৫৩, axe শূন্য |

**ফেজ ২ শর্ত:** সব টেস্ট স্যুট পাস; axe violation শূন্য থাকে; ডুপ্লিকেট কোডের পরিমাণ মাপা যায় (আগে/পরে); বাংলা ও ইংরেজি দুই মোডে হাতে-করে QA।

### 🟩 ফেজ ৩ — নতুন ফিচার ও উন্নয়ন (প্রয়োজন অনুযায়ী অগ্রাধিকার ক্রমে)
*লক্ষ্য: প্রোডাক্টের ঘাটতি ফিচার পূরণ — প্রতিটি আলাদা অনুমতি ও যাচাইসহ।*

| কাজ | ডিটেইল | শেষ হলে যা যাচাই হবে |
|-----|---------|------------------------|
| ৩.১ Face/Plate Blur (#১) | **Blocked / planned:** ডিটেক্টর মডেল, লাইসেন্স, বাস্তব test dataset ও privacy review দরকার; tool `available` করা যাবে না | Gate পূরণ না হওয়া পর্যন্ত upload disabled, endpoint 501; accuracy দাবি নেই |
| ৩.২ Convert/PDF টুল (#২) ✅ | PNG/JPEG/WebP, PDF↔image browser-এ; AVIF native canvas encoder থাকলে | Browser pixel/round-trip/ZIP test, network spy-তে API upload নেই |
| ৩.৩ ইন্টারঅ্যাক্টিভ এডিটর (#৬) ◐ | Crop drag/keyboard + Undo/Redo; ৮টি schema editor-এ settings Undo/Redo; specialized editor coverage অসম্পূর্ণ | Chromium keyboard/pixel/history test; পূর্ণ all-tool parity এখনও বাকি |
| ৩.৪ Privacy/FAQ/About পেজ (#৮) | ছবি কোথায় যায়, কী সংরক্ষিত হয় — স্পষ্ট লেখা | পেজগুলো sitemap-এ, i18n সম্পূর্ণ |
| ৩.৫ WebGPU + পারফরম্যান্স (#৭) | WebGPU EP (fallback WASM), model streaming | বেঞ্চমার্ক + fallback টেস্ট |
| ৩.৬ API docs/metrics (#৯) | OpenAPI + `/api/docs` + `/api/metrics` | ডক রুট কাজ করে, লগে গোপনীয়তা-নিরাপদ |
| ৩.৭ অ্যাকাউন্ট পুনর্গঠন (#১২) | **Blocked / disabled:** নিরাপদ crypto redesign-এর পর independent review দরকার | স্বতন্ত্র security sign-off ছাড়া চালু হবে না |

**ফেজ ৩ শর্ত:** প্রতিটি ফিচার আলাদা PR + নিজস্ব টেস্ট; বিদ্যমান সব স্যুট অক্ষত থাকে; নতুন দাবি (যেমন "সব ছবি ডিভাইস ছাড়ে না") যাচাইযোগ্য হলেই তবে প্রকাশিত।

---

## ৬. পরবর্তী ধাপ

1. ~~এই তালিকা দেখুন~~ → **ফেজ ১ সম্পন্ন** (২০২৬-১২-১৭): সব সংশোধন + CI গেট + PR #১০ বন্ধ।
2. **ফেজ ২ সম্পন্ন ও যাচাইকৃত:** commit `cc9d6d6` push হয়েছে; remote CI run `50075959653` ৫/৫ success। Phase 3-এর বর্তমান PR scope হলো validated ৩.২ এবং ৩.৩-এর safe subset; ৩.১/৩.৭ gated, ৩.৪–৩.৬ বাকি।

*সীমাবদ্ধতা: এই স্ক্যান কোড + চালানো টেস্ট-ভিত্তিক। বাস্তব ফোন/Firefox/Safari, screen reader ও স্বাধীন নিরাপত্তা অডিট এখনও আলাদা কাজ।*
