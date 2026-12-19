# Tools AI: সম্পূর্ণ বিদ্যমান ফিচার তালিকা, পর্যালোচনা ও আধুনিকায়ন পরিকল্পনা

**পর্যালোচনার তারিখ:** ১২ ডিসেম্বর ২০২৬

**পর্যালোচিত কোড:** `72bee7961f27b8192aff50ada16dcfeef5aaa90b`, সংস্করণ 0.3.0

**ধরন:** কোড ও কনফিগারেশন পর্যালোচনা, সীমিত HTTP পরীক্ষা এবং নির্দিষ্ট স্বয়ংক্রিয় পরীক্ষা; পূর্ণ বাস্তব-ব্রাউজার বা নিরাপত্তা পেন-টেস্ট নয়।

> **ঐতিহাসিক নোট:** নিচের findings নির্দিষ্ট পুরোনো commit-এর snapshot; বর্তমান page/tool inventory বা verified issue list নয়। বর্তমান inventory ও দুই-ফেজ plan-এর জন্য `docs/AUDIT-PLAN-BN-2026-12-16.md` দেখুন।
>
> **অগ্রগতি নোট:** নিচের findings নির্দিষ্ট পুরোনো commit-এর snapshot। পরবর্তী পরিবর্তনে account/backup UI সাময়িক বন্ধ, plugin write ও rate-limit hardening, Border rendering/reset, schema-control labels, কিছু বাংলা সংশোধন ও duplicate shell entry ঠিক করার কাজ করা হয়েছে। Face/Plate Blur-এর server prototype এখন আছে, কিন্তু plate coverage review-তে representative German fixtures miss হওয়ায় registry `planned` এবং public upload বন্ধ রাখা হয়েছে। বিস্তারিত বর্তমান অবস্থা `docs/IMPLEMENTATION-PROGRESS-BN.md` এবং `docs/PRIVACY-MODEL-VALIDATION.md`-এ; অবশিষ্ট কাজ এখনো সম্পূর্ণ নয়।

## ১. নির্বাহী সারসংক্ষেপ

সাইটটি ইতিমধ্যে ১৪টি ইমেজ টুল, বাংলা–ইংরেজি UI, ডার্ক থিম, ব্যাচ/ZIP, কিছু অফলাইন সুবিধা, মডেল-ভিত্তিক প্রসেসিং এবং API প্রদান করে। তবে তালিকাভুক্ত ১৪টির একটি, Face / Plate Blur, **পরিকল্পিত; কার্যকর ডিটেকশন নয়**। বাকি ১৩টির `available` অবস্থা রেজিস্ট্রিতে আছে—এটি প্রতিটি বোতাম সফলভাবে পরীক্ষিত হওয়ার প্রমাণ নয়।

**সবচেয়ে জরুরি সমস্যা:**
1. লোকাল অ্যাকাউন্টের ক্রিপ্টোগ্রাফি বাস্তবায়নে একাধিক বাধা আছে; নতুন অ্যাকাউন্ট তৈরির প্রথম ক্রিপ্টো ধাপই salt ছাড়া চলতে পারে না। তাই নিরাপদ ও কার্যকর অ্যাকাউন্ট/ব্যাকআপ হিসেবে উপস্থাপন করা এখনই উচিত নয়।
2. Face / Plate Blur-এর ডিটেকশন সার্ভারে বাস্তবায়িত নয়; ক্লায়েন্ট ও সার্ভারের ইনপুট ফরম্যাটও আলাদা। শুধু মডেল ফাইল দিলেই এটি চলবে না।
3. Border-এর rounded/radius কন্ট্রোল আউটপুটে প্রয়োগ হয় না; রিসেটেও ডায়নামিক কন্ট্রোল ও আসল state আলাদা হয়ে যাওয়ার ঝুঁকি সরাসরি কোডে দেখা যায়।
4. `robots.txt` ও sitemap-এ বাস্তব ডোমেইনের বদলে `tools-ai.example.com` রয়েছে; প্রকাশিত সাইটে সার্চ ইঞ্জিন ভুল ঠিকানা পাবে।
5. শেয়ার্ড UI কোড ও টুল-পেজের কাঠামো বহুবার পুনরাবৃত্ত; এর ফলে সংশোধন এক জায়গায় না হয়ে অনেক জায়গায় করতে হয়।

এই প্রতিবেদন সমস্যাগুলি **সংশোধন করেনি**; এটি করণীয় ও যাচাইয়ের ভিত্তি। স্ট্যাটিক পরীক্ষায় ধরা পড়েনি এমন অন্য বাগ থাকতে পারে।

## ২. পরিধি ও যাচাই পদ্ধতি

- মূল সোর্স: `config/tools.json`, `server.js`, `public/`-এর HTML/CSS/JS, service worker, manifest ও sitemap, `v1/` মডেল/রানটাইম, স্ক্রিপ্ট, Docker ও CI কনফিগারেশন। বিদ্যমান `docs/AUDIT.md`, `docs/AUDIT-BN.md` ও `docs/IMPROVEMENTS.md`-ও রেফারেন্স হিসেবে দেখা হয়েছে।
- স্ট্যাটিক পর্যালোচনায় ফিচার, সেটিংস, পেজ কাঠামো, পুনরাবৃত্ত ফাংশনের নাম ও নির্দিষ্ট কোড-পথ পরীক্ষা করা হয়েছে। একই নামে ফাংশন থাকলেই কোড হুবহু এক—এমন দাবি করা হচ্ছে না।
- `node scripts/check-registry.mjs`: **PASS**। `npm run smoke`: **PASS**, Node v22.22.3-এ মডেলের checksum, session এবং synthetic inference পরীক্ষিত।
- অস্থায়ী লোকাল সার্ভারে `/api/health`, `/api/tools`, face-blur-এর missing-model error, malformed path, gzip এবং model HEAD দেখা হয়েছে। `/api/tools` ১৪টি টুল ফেরত দেয়; `/%zz`-এ 400-এর পর সার্ভার সচল ছিল; gzip response এবং মডেল assembly/checksum দেখা গেছে। অচেনা `/api/nope` GET-এ 405 পাওয়া গেছে।
- Node WebCrypto দিয়ে বর্তমান PBKDF2 parameters-এর সমতুল্য পরীক্ষা: salt অনুপস্থিতিতে `TypeError`; salt যোগ করে non-extractable key export করতে গেলে `InvalidAccessException`। এটি সুনির্দিষ্ট API-আচরণ পরীক্ষা, পূর্ণ অ্যাকাউন্ট UI পরীক্ষা নয়।
- প্রতিটি টুলের সব অপশন, আসল ছবি, batch output, বিভিন্ন ব্রাউজার/ডিভাইস, accessibility, load, SSRF ও plugin আক্রমণ-পথের end-to-end পরীক্ষা এই পর্যালোচনায় করা হয়নি। jsdom page-boot স্ক্রিপ্ট আছে, কিন্তু এই পর্যালোচনায় সেটি চালানো হয়নি।

## ৩. সব পেজ ও দৃশ্যমান টুলের তালিকা

মোট **১৬টি HTML পেজ**: হোম `/`, `/roadmap.html`, এবং নিচের ১৪টি `/tools/<id>.html`। রেজিস্ট্রিতে মোট **৭৯টি tool-specific settings** আছে।

| # | টুল ও পেজের ID | বর্তমান উদ্দেশ্য ও প্রধান নিয়ন্ত্রণ | অবস্থা/বিশেষ পর্যবেক্ষণ |
|---|---|---|---|
| ১ | Background Remover `remove-bg` | ব্যাকগ্রাউন্ড অপসারণ; run mode, threads, threshold, feather, gamma, decontamination, matting, background/color, format/quality, max scale | available; ব্রাউজারে WASM এবং সার্ভার পথ আছে; বড় মডেল প্রয়োজন; batch ও compare UI আছে |
| ২ | ID Photo Maker `id-photo` | ID আকার, ব্যাকগ্রাউন্ড রং, print sheet, format ও quality | available; remove-bg সার্ভার API ব্যবহার করে; print sheet আছে; সম্পূর্ণ দেশভিত্তিক compliance ধরে নেওয়া যাবে না |
| ৩ | Image Upscaler `upscale` | ছবি ৪× upscale; সর্বোচ্চ input size | available; সার্ভার inference; পেজে footer অনুপস্থিত |
| ৪ | Face / Plate Blur `face-blur` | মুখ/নম্বরপ্লেট শনাক্ত করে blur করার প্রস্তাব; faces, plates, strength | **planned, কার্যকর নয়**; missing model ছাড়াও detector অসম্পূর্ণ এবং API contract অমিল |
| ৫ | Image Compressor `compress` | quality, format ও সর্বোচ্চ dimension | available; client-side; batch UI আছে |
| ৬ | Grayscale `grayscale` | conversion mode, invert, format/quality, max dimension | available; batch UI আছে |
| ৭ | Rotate / Flip `rotate` | rotation, horizontal/vertical flip, format/quality | available; batch UI আছে |
| ৮ | Image Resizer `resize` | শতাংশ, width, height, exact dimensions, format/quality | available; aspect-ratio ও distortion ব্যাখ্যা উন্নত করা দরকার |
| ৯ | Image Crop `crop` | left/top/right/bottom ও format/quality | available; সরাসরি টেনে crop করার UX উন্নত করার সুযোগ |
| ১০ | Color Adjust `adjust` | brightness, contrast, saturation, hue ও format/quality | available; batch UI আছে |
| ১১ | Image Filters `filter` | filter নির্বাচন ও format/quality | available; batch UI আছে |
| ১২ | Text Overlay `text-overlay` | text, font/size/color, x/y, stroke/color/width, alignment, opacity ও format/quality | available; বাংলা বর্ণনায় একাধিক ভুল |
| ১৩ | Border / Frame `border` | border width/color, rounded/radius, inner border/color/width ও format/quality | available হিসেবে তালিকাভুক্ত, কিন্তু rounded/radius বাস্তবে প্রয়োগ হয় না |
| ১৪ | Image Metadata `metadata` | ছবির metadata/EXIF/GPS সম্পর্কিত তথ্য দেখা; কোনো schema setting নেই | available; batch UI আছে; metadata-এর privacy implication স্পষ্ট করা দরকার |

**নোট:** অনেক টুলে একই format/quality নিয়ন্ত্রণ থাকা ব্যবহারকারীর জন্য স্বাভাবিক; এটি নিজেই duplicate feature বা মুছে ফেলার কারণ নয়। আলাদা টুলে কাজের প্রয়োজন ভিন্ন।

## ৪. অন্যান্য বিদ্যমান আইটেম ও সক্ষমতা

### ব্যবহারকারী ও UI
- হোমে টুল কার্ড, search, favorites, টুল সক্রিয়/নিষ্ক্রিয় করার সেটিংস, টুল ও global settings drawer।
- ইংরেজি/বাংলা ভাষা, light/dark theme, পেজের skip link, progress/status ও notifications; কিছু জায়গায় keyboard shortcut, drag-and-drop, ফাইল ব্রাউজ ও clipboard paste। সকল পেজে একই মাত্রায় কাজ করে কি না আলাদাভাবে যাচাই করা দরকার।
- কিছু টুলে before/after preview; একাধিক ফাইলের queue ও ZIP download, শেয়ার্ড batch module-এ সর্বোচ্চ ১২ আইটেমের সীমা। সব টুলে একই batch অভিজ্ঞতা নেই।
- লোকাল settings, import/export/reset, browser-local account ও encrypted backup-এর UI/কোড আছে; **অ্যাকাউন্ট সম্পর্কিত গুরুত্বপূর্ণ ত্রুটির জন্য এটিকে বর্তমানে কার্যকর/নিরাপদ বলে ধরা যাবে না**। Telemetry opt-in ডিফল্টে বন্ধ।
- PWA manifest, service worker shell/runtime cache, model cache, icon, sitemap ও robots ফাইল আছে। Offline সাপোর্ট আংশিক ও শর্তসাপেক্ষ; server inference-এর জন্য সার্ভার প্রয়োজন।

### API ও প্রযুক্তিগত ব্যবস্থা
- `GET /api/health`, `GET /api/tools` এবং `GET/HEAD /v1/isnet-small.onnx`, `/v1/espcn_x4.onnx`।
- `POST /api/infer/remove-bg`, `/api/infer/upscale`, `/api/infer/face-blur`, `/api/infer/remove-bg/batch`, `/api/fetch-image` এবং plugin নিবন্ধন/ইনফারেন্স; plugin list ও delete এবং OPTIONS handling। Face-blur endpoint বাস্তবায়িত detector নয়।
- মডেল assembly ও checksum, vendored ONNX Runtime WASM, ISNet-small-এর তিনটি অংশ, ESPCN x4 model; YuNet model repo-তে নেই।
- কিছু endpoint-এ rate limiting, SSRF প্রতিরোধের কোড, body limits, timeout, CSP ও অন্যান্য নিরাপত্তা headers, static gzip/ETag, Docker এবং CI আছে। এগুলোর উপস্থিতি নিরাপত্তা বা production readiness-এর পূর্ণ নিশ্চয়তা নয়।
- `scripts/check-registry.mjs`, `scripts/smoke.mjs`, `scripts/check-pages.mjs` পরীক্ষা সরবরাহ করে। CI-তে syntax, registry, smoke এবং jsdom boot আছে।

## ৫. নিশ্চিত সমস্যা ও নির্দেশিত সংশোধন

**অগ্রাধিকার:** P0 = নিরাপত্তা/ডেটা বা প্রকাশে বাধাদানকারী; P1 = গুরুত্বপূর্ণ কাজ ভাঙা বা বিভ্রান্তিকর; P2 = ব্যবহারযোগ্যতা/রক্ষণাবেক্ষণ; P3 = পরবর্তী উন্নয়ন।

| ID | গুরুত্ব | সমস্যা ও প্রমাণ | প্রভাব ও করণীয় |
|---|---|---|---|
| F01 | P0 | `public/js/store.js:25–29`: PBKDF2 `deriveKey`-তে `salt` argument নেওয়া হলেও algorithm-এ দেওয়া হয় না। Node WebCrypto সমতুল্য পরীক্ষা salt প্রয়োজন বলে ব্যর্থ। | অ্যাকাউন্ট তৈরি ও সংশ্লিষ্ট password-derived কার্যক্রম বাধাগ্রস্ত। salt সহ সঠিক WebCrypto parameters এবং বাস্তব browser integration test দরকার। ঠিক না হওয়া পর্যন্ত account/backup প্রতিশ্রুতি লুকান বা experimental বলুন। |
| F02 | P0 | `store.js:29, 68`: derived key non-extractable, অথচ পরে `exportKey('raw', passwordKey)` করা হয়। `:37–44, 71–72`: wrapping-এ JWK object পাঠানো এবং AES-GCM algorithm-এ IV না দেওয়ার মতো পৃথক API সমস্যা আছে। | শুধু salt ঠিক করলে বাকি ধাপও ঠিক হবে না। WebCrypto-এর সঠিক CryptoKey/IV ব্যবহার করে সম্পূর্ণ flow পুনর্নির্মাণ ও round-trip পরীক্ষা করুন। বিশেষজ্ঞ security review ছাড়া নিজস্ব crypto design প্রকাশ করবেন না। |
| F03 | P0 | `store.js:68–79`: কল্পিতভাবে export সফল করলেও একই derived key material-কে `passwordHash` নামে সংরক্ষণ করে সেটিই wrapping key হিসেবে ব্যবহারের নকশা। | এভাবে key material সংরক্ষণ করা হলে সেটিংস key সুরক্ষার উদ্দেশ্য ব্যর্থ হবে; এটি বর্তমান সফল data breach-এর দাবি নয়—বর্তমান flow আগেই ব্যর্থ। স্বতন্ত্র verifier ও encryption keys, domain separation, অনন্য salt/IV, versioned format ও migration ব্যবহার করুন। |
| F04 | P1 | `store.js:112–117`: `signOut()` persisted `ACCT_KEY` সরায়। | লোকাল অ্যাকাউন্ট ভবিষ্যতে ঠিক হলেও sign-out মানে স্থায়ী account record মুছে যাওয়া হতে পারে; সাধারণ sign-out বনাম delete আলাদা করুন এবং পুনরায় sign-in test যোগ করুন। |
| F05 | P1 | `server.js`-এর `handleFaceBlur`-এ YuNet TODO ও unconditional error; `v1/yunet.onnx` নেই। `public/js/face-blur.js:123–130` run button নিষ্ক্রিয় করে। | শুধু মডেল স্থাপন করলেই face/plate detection কাজ করবে না। মডেল, inference, পৃথক face ও plate detection, ফল যাচাই ও ব্যর্থতার UX তৈরি করুন অথবা planned হিসেবে স্পষ্ট রাখুন; ভুলভাবে privacy protection দাবি করবেন না। |
| F06 | P1 | `face-blur.js:133–148` raw RGBA `application/octet-stream` পাঠায়; `server.js`-এর face-blur handler `image/png` চায়। | ফিচার সক্রিয় করার আগেই client/server contract এক করুন এবং উভয় ধরনের প্রত্যাশিত/error response-এর integration test করুন। |
| F07 | P1 | `public/js/border.js:153–157, 170–181`: rounded/radius পড়া হলেও বাস্তবে বৃত্তাকার clipping/drawing করা হয় না। | দৃশ্যমান সেটিং পরিবর্তনে প্রতিশ্রুত ফল পাওয়া যায় না। বাস্তবায়ন ও pixel/screenshot test করুন, অথবা কন্ট্রোল সরিয়ে ‘শীঘ্রই’ দেখান। |
| F08 | P1 | `border.js:285–287, 306–312`, `controls.js:33–48`: কন্ট্রোল পুরোনো values object ধরে; reset নতুন `state.settings` object বানায়, আর `loadSettings()` পুরোনো static ID খোঁজে। | reset-এর পর প্রদর্শিত মান ও state বিচ্ছিন্ন হতে পারে, পরবর্তী পরিবর্তনে পুরোনো object-ও বদলায়। একটি অভিন্ন state বজায় রাখুন বা controls পুনরায় render/`setValue` করুন; অন্য টুলেও একই pattern পরীক্ষা করুন। |
| F09 | P1 | `public/robots.txt` ও `public/sitemap.xml`: `https://tools-ai.example.com` placeholder। | বাস্তব ডোমেইন প্রকাশে ভুল sitemap। deploy origin দিয়ে generate করুন, সব URL 200/canonical পরীক্ষা করুন; planned page indexing নীতি ঠিক করুন। |
| F10 | P2 | `public/js/controls.js:61–68, 73–110`: দৃশ্যমান label একটি `div/span`, ইনপুটের সঙ্গে `for`/`id` বা `aria-labelledby` সংযোগ নেই; toggle-এর label-এ দৃশ্যমান নাম নেই। | screen reader-এ controls-এর নাম হারানোর সম্ভাবনা। semantic `label` ও অনন্য id দিন; axe ও বাস্তব screen-reader পরীক্ষা করুন। |
| F11 | P2 | `config/tools.json:830, 840, 892–993, 1359–1519`-এ উদাহরণ: flip-কে ‘অর্ধাকৃতি’, exact dimension-কে ‘নিখিল’, ‘টেক্সত’, ‘উbdম্বিত’। | বাংলা UI বিভ্রান্তিকর ও অপেশাদার দেখায়। ভাষাগত পর্যালোচনায় যথাক্রমে উল্টানো/নির্দিষ্ট মাত্রা/টেক্সট/উল্লম্ব ইত্যাদি ঠিক করুন। |
| F12 | P2 | `public/sw.js:18`: `/tools/metadata.html` একই shell তালিকায় দুইবার। | অপ্রয়োজনীয় পুনরাবৃত্তি ও সম্ভাব্য বাড়তি cache কাজ; একবার রাখুন এবং uniqueness test যোগ করুন। |
| F13 | P2 | `public/tools/upscale.html`-এ অন্যান্য টুলের মতো footer নেই। `public/index.html`-এ manifest link-ও নেই, যদিও টুল পেজে আছে। | পেজগুলির চেহারা/ইনস্টলযোগ্যতার অভিজ্ঞতা অসামঞ্জস্যপূর্ণ; shared shell ও উপযুক্ত manifest link যাচাই করুন। |
| F14 | P2 | `GET /api/nope` পরীক্ষায় 404-এর বদলে 405 এসেছে। | অজানা resource ও ভুল method আলাদা বোঝা কঠিন; routing contract নির্ধারণ করে unknown path-এ 404, পরিচিত path-এর ভুল method-এ 405 ও `Allow` পরীক্ষা করুন। |
| F15 | P2 | `server.js:94` সরাসরি `X-Forwarded-For` থেকে rate-limit IP পড়ে; `:68–76` admin key না থাকলে loopback থেকে plugin mutation অনুমোদন করে। | **deployment-নির্ভর ঝুঁকি:** সরাসরি exposed সার্ভারে spoofed forwarded header অথবা loopback reverse proxy-এর পেছনে প্রকৃত remote request local মনে হওয়া সম্ভব। Trusted proxy policy, মূল socket IP, যথাযথ authentication ও proxy integration tests জরুরি। বিদ্যমান admin-key gate ও rate limit আছে; এগুলো পুরোপুরি অনুপস্থিত নয়। |

### অতিরিক্ত পরীক্ষাযোগ্য পর্যবেক্ষণ—নিশ্চিত বাগ হিসেবে গণনা নয়

- `border.js:162–181`-এ inner border চালু হলে canvas size না বাড়িয়ে ছবির offset বাড়ে; এর ফলে ছবির ডান/নিচ অংশ কাটতে পারে। বিভিন্ন width ও চিত্র-আকারে pixel test করে নিশ্চিত করুন। একই ফাইলে WebP quality path-ও পরীক্ষা করা দরকার।
- `metadata.js:262` এমন `viewOriginal` ID স্পর্শ করে যা metadata HTML-এ নেই; optional chaining আছে, তাই এটি একাই crash-এর প্রমাণ নয়। উদ্দেশ্য কী তা যাচাই করে মৃত reference সরান বা সঠিক UI দিন।
- অনেক `*Slider`/`*Val` reference স্থির HTML-এ দেখা যায় না। Schema-driven controls হওয়ায় শুধু HTML-এ ID না পাওয়া সবক্ষেত্রে bug নয়; তবু reset/সিঙ্কের ক্ষেত্রে F08-এর মতো আচরণভিত্তিক পরীক্ষা জরুরি।
- `/api/tools`-এর cached fallback `store.js`-এ আছে, কিন্তু সব পেজ একইভাবে ব্যবহার করে না; `upscale.js` সরাসরি fetch করে এবং upscale/ID-photo-র server inference offline-এ চলবে না। প্রথম ভিজিট, পূর্বে cache হওয়া ভিজিট, network loss ও পুরোনো cache পৃথকভাবে পরীক্ষা করুন।
- Service worker shell cache লেখার আগে প্রতিটি response-এর status যাচাই করে কি না, cache version/update ও storage eviction behavior, এবং offline-এ অজানা পেজে index fallback বিভ্রান্তি তৈরি করে কি না পরীক্ষা করুন।
- মডেল, image decoder, বড় ছবি, দূষিত input, output orientation, transparency, browser memory এবং বিভিন্ন output format-এর correctness বিস্তারিত যাচাই বাকি।

## ৬. দুইবার থাকা, অপ্রয়োজনীয়তা ও একীভূত করার সিদ্ধান্ত

| পর্যবেক্ষণ | সিদ্ধান্ত |
|---|---|
| `toast` নামে ফাংশন ১৪টি JS মডিউলে; `loadFile` ১৩টিতে, `boot` ১৩টিতে, `bootChrome`/`setStatus`/`setProgress`/`notifyStatus`/`sweepI18n` প্রায় ১২টিতে পাওয়া যায়। | এগুলি নামের ভিত্তিতে আনুমানিক গণনা; হুবহু এক হওয়া ধরে নেওয়া যাবে না। আচরণগত পার্থক্য নথিবদ্ধ করে shared UI/upload/status/i18n modules-এ ধাপে ধাপে আনুন; regression test আগে। |
| অধিকাংশ ১৪টি টুল পেজে header, dropzone, layout ও footer-এর পুনরাবৃত্ত markup। | shared template/build step বা component shell ব্যবহার করুন; প্রতিটি টুলের নিজস্ব processing ও বিশেষ UI রাখুন। Footer না থাকা পেজটিও ঠিক হবে। |
| service worker-এ metadata URL দুইবার। | একটি বাদ দিন, uniqueness test দিন। |
| বাংলা ও ইংরেজি dictionary-তে একই key নাম। | পৃথক locale-এ একই key থাকা **ইচ্ছাকৃত**, একে duplicate bug ধরে মুছবেন না। একই locale/object-এর ভেতরে আসল সংঘর্ষ থাকলে AST-ভিত্তিক পরীক্ষা করুন। আনুমানিক unused-key scan dynamic lookup মিস করতে পারে; পর্যালোচনা ছাড়া string মুছবেন না। |
| format/quality, resize ও অন্যান্য সাধারণ ক্ষমতা বিভিন্ন টুলে আছে। | ভিন্ন workflow-তে পুনরাবৃত্ত কন্ট্রোল অনেক সময় প্রয়োজনীয়। UI/implementation শেয়ার করুন, কিন্তু শুধু নাম এক বলে feature বাদ দেবেন না। |
| `docs/AUDIT.md`, `docs/AUDIT-BN.md` ও `docs/IMPROVEMENTS.md` এবং এই নতুন প্রতিবেদন। | এগুলি ভিন্ন তারিখ/ভাষা/উদ্দেশ্যের রেকর্ড; ইতিহাস মুছবেন না। একটি current issue tracker-এ অবস্থা, মালিক ও প্রমাণ যুক্ত করে পুরোনো রিপোর্টকে dated snapshot চিহ্নিত করুন। |
| `/` এবং `/index.html`, model-এর বিভিন্ন অংশ ও browser/server runtime। | সম্ভাব্য alias বা আলাদা runtime/deployment প্রয়োজন; কেবল নাম দেখে অপ্রয়োজনীয় বলে সরানো যাবে না। |

## ৭. কী রাখা, কী আপাতত সরল করা, কী যোগ করা উচিত

**অবশ্যই রাখুন ও শক্তিশালী করুন:** সহজ client-side image tools, local-first/privacy পছন্দ, বাংলা ও ইংরেজি, accessibility, নিরাপদ file handling, নির্ভরযোগ্য output, search/favorites, batch ও settings export। Processing কোথায় হচ্ছে—browser না server—প্রতিটি টুল ও প্রতিটি run-এ স্পষ্ট রাখুন।

**আপাতত গোপন/সীমিত করুন:** অসম্পূর্ণ Face/Plate Blur-কে planned badge ও বোতাম নিষ্ক্রিয় অবস্থায় রাখুন; account/backup সঠিক ও স্বাধীনভাবে পর্যালোচিত না হওয়া পর্যন্ত experimental/disabled করুন; backend প্রযুক্তির নাম ও model hash প্রথম স্ক্রিনে প্রাধান্য না দিয়ে ‘প্রযুক্তি ও গোপনীয়তা’ অংশে স্থানান্তর বিবেচনা করুন। ফিচার মুছে ফেলার আগে ব্যবহার ও ব্যবসায়িক প্রয়োজন যাচাই করুন।

**উচ্চ-মূল্যের ঘাটতি:** একীভূত editing workflow, নির্ভরযোগ্য reset, interactive crop, undo/redo, output size/format-এর পরিষ্কার ব্যাখ্যা, image-specific quality পরীক্ষা, cross-browser QA, স্পষ্ট offline status, সাহায্য/FAQ, privacy notice এবং report-a-problem পথ।

## ৮. আধুনিক ও পেশাদার UX-এর প্রস্তাব

1. **হোম:** ‘কী করতে চান?’ সার্চ, ছবি সম্পাদনা/AI/গোপনীয়তা বিভাগ, পরিষ্কার বাংলা নাম, favorites, একটি ছোট privacy ব্যাখ্যা; `planned` ও `server required` ব্যাজ। কোনো সাজসজ্জা যেন প্রধান কাজকে ঢেকে না দেয়।
2. **একীভূত এডিটর:** Upload → সম্পাদনা → preview → export—এই পথ বজায় রেখে বাম পাশে tools, কেন্দ্রে canvas, ডান পাশে context-sensitive settings। মোবাইলে একই জিনিস bottom sheet/accordion; বিদ্যমান আলাদা পেজ রিডাইরেক্ট নয়, প্রথমে প্রয়োজন যাচাই।
3. **ফাইল অভিজ্ঞতা:** সমর্থিত format ও size আগে দেখান; ভুল ফাইল/বড় ফাইল/ব্যর্থ প্রক্রিয়ার জন্য actionable message দিন; progress, cancel, retry, upload replace ও নিরাপদ object-URL cleanup যোগ করুন।
4. **Preview:** draggable crop/resize handles, zoom/pan, before/after slider, keyboard সমর্থন, undo/redo, output মাত্রা ও অনুমানিক file size; পরিবর্তন ডিভাইসকে আটকে না দিয়ে worker-এ চালানোর সম্ভাবনা যাচাই।
5. **Batch:** ফাইলভিত্তিক অগ্রগতি, ব্যর্থ আইটেম retry, cancel, filename সংঘর্ষ নিরসন, সীমার স্পষ্ট বার্তা ও ZIP-এ error summary; টুলভেদে যা সমর্থিত তা পরিষ্কার দেখান।
6. **Privacy/trust:** local বা server mode-এর পাশে ব্যাখ্যা, প্রথম server upload-এর আগে অবহিত সম্মতি, retention/সার্ভার লগ নীতি, metadata/GPS সম্পর্কে সতর্কতা। ‘সবসময় offline’ বা ‘সব ছবিই ডিভাইস ছাড়ে না’—এমন সাধারণ দাবি করবেন না।
7. **ডিজাইন সিস্টেম:** রঙ, spacing, type scale, icon, focus, button, empty/loading/error/success state-এর reusable tokens ও components; বাংলা ও ছোট স্ক্রিনে লাইন ভাঙা পরীক্ষা। শুধু animation বা glass effect নয়—গতি ও পাঠযোগ্যতাই অগ্রাধিকার।
8. **Accessibility:** WCAG 2.2 AA লক্ষ্য; label, keyboard-only flow, modal focus return/trap, screen reader announcements, contrast, zoom 200%, touch target ও reduced motion পরীক্ষা। বিদ্যমান skip link/ARIA থাকলেও পূর্ণ compliance প্রমাণিত নয়।
9. **ভাষা:** বাংলা ভাষাবিদের সম্পাদনা, একই পরিভাষা, ইংরেজি fallback, locale-specific number ও accessible নাম; টুল বদলালে ভাষা ও theme স্থিতিশীল রাখুন।

## ৯. প্রযুক্তিগত ও নিরাপত্তা আধুনিকায়ন

- **আর্কিটেকচার:** `server.js`-কে routing, image codecs, inference, plugin, security ও static serving মডিউলে ভাগ করুন। Shared frontend-এর জন্য upload, progress, toast, settings, batch, export ও tool shell আলাদা করুন। নতুন framework বাধ্যতামূলক নয়; প্রয়োজনে কম জটিল সমাধান বেছে নিন।
- **Settings:** registry schema থেকে default, validation ও render-এর একটি উৎস; server-side validation, versioned local storage ও migration। প্রতিটি slider/select/toggle output-এ প্রভাব ফেলে কি না পরীক্ষা।
- **Crypto ও account:** আগে F01–F04 সমাধান ও independent review; standard WebCrypto ব্যবহার, password verifier ও encryption key আলাদা, নতুন random IV, format version ও backup recovery test। লোকাল অ্যাকাউন্ট cloud authentication বা device sync নয়—এটি স্পষ্ট বলুন।
- **API security:** plugin mutation default-deny/admin authentication, trusted reverse proxy policy, network egress/redirect/DNS rebinding পরীক্ষা, image parsing সীমা, concurrency/memory সীমা, rate-limit bypass পরীক্ষা এবং অপ্রয়োজনীয় API exposure কমানো। Existing controls আছে, কিন্তু deployment-এ যাচাই আবশ্যক।
- **Performance:** বিদ্যমান gzip/ETag বজায় রেখে বাস্তব measurement; lazy-load heavy runtime/model, model download progress ও cache lifecycle, image decode/processing workers, low-memory সীমা। WebGPU কেবল benchmark ও fallback-এর পর বিবেচনা করুন; ব্রটলি থাকলেই সাইট ভালো—এমন নয়।
- **SEO/PWA:** বাস্তব canonical origin দিয়ে sitemap/robots তৈরি, ইউনিক title/description, যথাযথ manifest, cache versioning ও install/update/offline QA। পরিকল্পিত পেজ public index-এ রাখা হবে কি না নীতিগত সিদ্ধান্ত।
- **API ও operations:** versioned contract/OpenAPI, structured privacy-safe logs, health/readiness পার্থক্য, সীমিত metrics, latency/error monitoring, CI dependency pinning, release checklist ও rollback। ছবির তথ্য বা account secrets লগ করবেন না।

## ১০. ধাপে ধাপে রোডম্যাপ ও গ্রহণযোগ্যতার মাপকাঠি

সময় ও জনবল মাপা হয়নি; নিচের ধাপ ক্রম, কোনো প্রতিশ্রুত সময়সীমা নয়।

| ধাপ | কাজ | শেষ করার পরীক্ষাযোগ্য শর্ত |
|---|---|---|
| ০ — নিরাপত্তা ও সত্যতা | account/backup নিরাপদে disable বা পুনর্নির্মাণ; Face Blur ও processing mode-এর পরিষ্কার অবস্থা; plugin/proxy deployment hardening; sitemap origin | ভুল privacy দাবি নেই; account flow-তে create/sign-in/sign-out/backup/recovery ও crypto review পাশ; direct এবং reverse-proxy security tests পাশ |
| ১ — ভাঙা ব্যবহার ঠিক | F05–F14, বিশেষত border rounded, reset-state, face contract, বাংলা typo, label, footer, duplicate cache entry | প্রতিটি control পরিবর্তনে ফলের স্বয়ংক্রিয় test; reset ও reload test; 404/405, sitemap ও বাংলা UI যাচাই |
| ২ — ভিত্তি পরিষ্কার | shared tool shell ও UI modules; registry-driven defaults; API contract; অনুরূপ কোড অপসারণ | ১৪ টুলের আচরণগত regression suite; accessibility ও visual diffs পর্যালোচিত; পরিবর্তিত পেজে duplicate shell/helper কমে |
| ৩ — সেরা দৈনন্দিন UX | একীভূত workflow, preview/crop, batch retry, offline ও error states, বাংলা সম্পাদনা | বাস্তব ব্যবহারকারীর task-completion test; keyboard, screen-reader ও মোবাইল টাস্ক সম্পন্ন; সিদ্ধান্তের জন্য baseline-সহ performance data |
| ৪ — পরবর্তী ফিচার | face/plate blur পূর্ণ বাস্তবায়ন, metadata privacy controls, চাহিদা থাকলে নতুন format/PDF, WebGPU বা cloud | user demand, মডেল license/privacy ও cost যাচাই; accuracy/quality benchmarks, compatibility, security review ও fallback পাশ করে তবেই launch |

## ১১. প্রস্তাবিত পূর্ণ পরীক্ষা-চেকলিস্ট

- **সব ১৪ টুল:** বাংলা/ইংরেজি, light/dark, upload/drop/paste যেখানে প্রযোজ্য, প্রতিটি setting-এর minimum/default/maximum, reset, download, রিলোড, সঠিক extension/MIME, transparency ও metadata আচরণ। planned tool-এ স্পষ্ট disabled state।
- **ছবির ধরন:** ছোট/বড়/খুব বড়, portrait/landscape, transparency, EXIF orientation, non-ASCII filename, corrupt/empty, সমর্থিত JPEG/PNG/WebP; output dimensions ও pixel quality যাচাই। AVIF/HEIC ইত্যাদি বর্তমানে সমর্থিত ধরে নেবেন না।
- **Batch:** ১/১২/সীমার বেশি, duplicate names, একটি ব্যর্থ item, cancel/retry, ZIP content, memory cleanup; আলাদা টুলের বাস্তব support নিশ্চিত করুন।
- **AI:** local ও server path, প্রথম model download, checksum ব্যর্থতা, দুর্বল নেটওয়ার্ক, timeout, memory pressure, নির্ভুলতার প্রতিনিধি dataset, fallback ও কোনো ছবি সার্ভারে গেলে স্পষ্ট consent।
- **অ্যাকাউন্ট:** অন্তত create, ভুল/সঠিক password, sign-out/sign-in, password change, encrypted export/import, corrupt backup, আলাদা device/browser, অনুপস্থিত WebCrypto ও migration; security specialist-এর নকশা পর্যালোচনা।
- **Browser/device:** Chrome, Firefox, Safari ও Android/iOS; প্রথম ব্যবহার, installed PWA, online/offline/পুনরায় online, পুরোনো service worker update, quota পূর্ণ।
- **Accessibility:** keyboard, screen reader, নামযুক্ত form controls, focus order/modal, responsive zoom, contrast, reduced motion; স্বয়ংক্রিয় axe-এর পাশাপাশি মানব পরীক্ষা।
- **Server/security:** method/path, payload limits, malformed image, concurrency, timeout, upload privacy, plugin authorization, trusted proxy, IPv4/IPv6/redirect/DNS-ভিত্তিক SSRF ও rate-limit tests—নিয়ন্ত্রিত test environment-এ।
- **CI:** registry/schema/translation validation, unit ও integration, আসল browser E2E এবং screenshot/pixel regression। বর্তমান jsdom harness canvas ও browser API mock করে, ফলে boot pass মানেই বাস্তব image output বা পূর্ণ UI সঠিক নয়। Node ঘোষিত minimum >=18-এ আলাদা CI চালিয়ে compatibility যাচাই করুন; বর্তমান CI Node 22 ব্যবহার করে।

## ১২. প্রমাণের প্রধান ফাইল

- রেজিস্ট্রি ও সব টুলের বিবরণ: `config/tools.json`
- অ্যাকাউন্ট/settings: `public/js/store.js`; controls: `public/js/controls.js`
- Face Blur: `public/js/face-blur.js`, `public/tools/face-blur.html`, `server.js`
- Border: `public/js/border.js`; বাংলা অনুবাদ: `public/js/i18n.js`, `config/tools.json`
- Offline/PWA/SEO: `public/sw.js`, `public/manifest.webmanifest`, `public/robots.txt`, `public/sitemap.xml`
- API, নিরাপত্তা ও inference: `server.js`; test ও CI: `scripts/`, `.github/workflows/ci.yml`

**সীমাবদ্ধতার সারকথা:** এই প্রতিবেদন দৃশ্যমান কোড ও চালানো পরীক্ষার ভিত্তিতে নিশ্চিত সমস্যা, যাচাইযোগ্য ঝুঁকি এবং ভবিষ্যৎ ধারণা আলাদা করেছে। সম্পূর্ণ সব সম্ভাব্য ত্রুটি পাওয়ার নিশ্চয়তা দিতে ব্যবহারকারী-পরীক্ষা, production configuration review, বাস্তব-browser automation এবং স্বাধীন security audit প্রয়োজন।
