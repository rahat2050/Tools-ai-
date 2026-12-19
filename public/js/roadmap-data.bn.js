// Roadmap content data — Bengali locale. Keep group/item structure aligned with en.
export default [
  {
    "status": "done",
    "version": "Phase 2 · 2026-12",
    "subtitle": "নির্ভরযোগ্যতা · প্রবেশগম্যতা · স্থাপত্য",
    "items": [
      {"status":"done","category":"i18n","title":"ইংরেজি ও বাংলা আলাদা locale module-এ; অব্যবহৃত অনুবাদ key অপসারণ","detail":"Locale completeness gate অনুপস্থিত বা অব্যবহৃত key CI-তে ধরা পড়ে।"},
      {"status":"done","category":"স্থাপত্য","title":"১১টি image editor-এ shared ui.js helper","detail":"Toast, status, progress, byte formatting, static i18n sweep ও page chrome-এর একটিই বাস্তবায়ন।"},
      {"status":"done","category":"মান","title":"১৯টি public page-এর shell consistency gate","detail":"Navigation label, landmark, footer structure ও English fallback স্বয়ংক্রিয়ভাবে যাচাই হয়।"},
      {"status":"done","category":"বৈশিষ্ট্য","title":"ID Photo Maker ও Image Upscaler-এ batch processing","detail":"একাধিক ছবি নির্বাচন, একটির পর একটি server inference, প্রতি ফাইলের ফল এবং ZIP download — shared batch queue-তে।"},
      {"status":"done","category":"প্রবেশগম্যতা","title":"Loading skeleton এবং page-level runtime error boundary","detail":"Registry-নির্ভর control লোডের সময় placeholder দেখায়; অপ্রত্যাশিত runtime error বর্তমান ভাষায় জানায়।"},
      {"status":"done","category":"নির্ভরযোগ্যতা","title":"সঠিক HTTP status-সহ ব্র্যান্ডেড দ্বিভাষিক 404 পেজ","detail":"অজানা static route-এ site shell থাকে; API error JSON এবং অনুপস্থিত asset-ও 404 থাকে।"},
      {"status":"done","category":"গতি","title":"JavaScript module asset (.mjs)-এও gzip compression","detail":"Lazy-loaded ONNX Runtime bundle-এর বিদ্যমান on-demand compression যাচাই করা হয়েছে।"},
      {"status":"done","category":"বিস্তার","title":"Roadmap-এর content ইংরেজি ও বাংলায় data-driven","detail":"একই section ও item গঠন দুই locale-এ ব্যবহৃত; সম্পন্ন ও পরিকল্পিত কাজ সঙ্গত থাকে।"},
      {"status":"done","category":"গোপনীয়তা","title":"দ্বিভাষিক privacy ও ছবি প্রক্রিয়াকরণ নির্দেশিকা","detail":"সব page-এর footer থেকে স্থানীয় processing, সম্মতিসাপেক্ষ server processing এবং browser-এ থাকা তথ্যের ব্যাখ্যা পাওয়া যায়।"},
      {"status":"done","category":"নতুন ব্যবহারকারী","title":"Local/server processing label-সহ dashboard-এ কাজভিত্তিক shortcut","detail":"সাধারণ পাঁচটি কাজ থেকে সরাসরি উপযুক্ত tool-এ যাওয়া যায়; EN/BN বর্ণনায় consent ও local processing-এর তথ্য থাকে।"}
    ]
  },
  {
    "status": "done",
    "version": "v0.3.0", 
    "subtitle": "বৈশিষ্ট্য · মান · বিস্তার",
    "items": [
      {"status":"done","category":"বৈশিষ্ট্য","title":"ব্যাচ মোড: সর্বোচ্চ ১২টি ছবি সারিতে, একটির পর একটি প্রসেসিং, প্রতিটির অবস্থা এবং এক ক্লিকে ZIP রপ্তানি","detail":"প্রোডাক্টের ছবি নিয়ে কাজ করতে এখন প্রতিটি ছবির জন্য আলাদা আপলোড লাগে না।"},
      {"status":"done","category":"মান","title":"প্রান্তের রঙ পরিষ্কার: আধা-স্বচ্ছ পিক্সেল থেকে পুরোনো ব্যাকগ্রাউন্ডের আভা সরানো","detail":"কাটআউটের প্রান্তে আগের ব্যাকগ্রাউন্ডের রঙের বলয় থাকে না।"},
      {"status":"done","category":"API","title":"সার্ভার সরাসরি image/png গ্রহণ করে (বিশুদ্ধ JavaScript PNG decoder; ৮/১৬-bit, non-interlaced)","detail":"API ব্যবহারকারীরা আগে ব্রাউজারে পিক্সেল ডিকোড না করেই ফাইল আপলোড করতে পারেন।"},
      {"status":"done","category":"নির্ভরযোগ্যতা","title":"PWA: অ্যাপ শেল ও runtime ফাইল service worker আগেই ক্যাশ করে; প্রথমবার খোলার পর অফলাইনে চলে","detail":"নেটওয়ার্ক দুর্বল হলেও কাজ আটকে থাকে না; পরেরবার দ্রুত খোলে।"},
      {"status":"done","category":"ডেভেলপার অভিজ্ঞতা","title":"CI: প্রতিটি push-এ syntax, registry/i18n, model smoke, jsdom page boot, regression এবং বাস্তব Chromium suite চলে","detail":"মডেল, পেজ বা ব্রাউজারের regression রিলিজের আগেই ধরা পড়ে।"},
      {"status":"done","category":"মান","title":"Border / Frame-এর rounded corner ও inner frame-এর বাস্তব-browser pixel test","detail":"Chromium suite-এ light/dark মোড ও ৩২০ px প্রস্থে axe check-সহ যাচাই হয়।"}
    ]
  },
  {
    "status": "done",
    "version": "v0.2.0",
    "subtitle": "গতি · নির্ভরযোগ্যতা · নিয়ন্ত্রণ",
    "items": [
      {"status":"done","category":"নির্ভরযোগ্যতা","title":"Hybrid inference: cross-origin isolated হলে browser-এর WASM, অন্যথায় server API","detail":"SharedArrayBuffer বন্ধ থাকা framed preview-সহ সব browser context-এ টুল চলে।"},
      {"status":"done","category":"API","title":"Public inference endpoint POST /api/infer/remove-bg (raw RGBA ইন → uint16 mask আউট)","detail":"Browser ছাড়াই headless ও batch ব্যবহারের সুযোগ; local mode-এর একই checksum-যাচাইকৃত model।"},
      {"status":"done","category":"গতি","title":"Browser model cache (Cache API) + SHA-256 যাচাইকৃত ৩ অংশের model এক ফাইল হিসেবে পরিবেশন","detail":"৪২ MB model একবার ডাউনলোড হয়; পরেরবার দ্রুত লোড হয় এবং পরিবর্তন শনাক্ত করা যায়।"},
      {"status":"done","category":"নিয়ন্ত্রণ","title":"Dashboard-এ প্রতি-টুল চালু/বন্ধ এবং schema-ভিত্তিক settings drawer","detail":"ব্যবহারকারী কোন টুল দেখবেন ও তার মান কী হবে ঠিক করেন; সেটিংস কেবল স্থানীয়ভাবে থাকে।"},
      {"status":"done","category":"নিয়ন্ত্রণ","title":"Live mask control: threshold, edge feather, alpha gamma, preset, run mode ও thread নির্বাচন","detail":"আবার inference না চালিয়েই মান ঠিক করা যায়; ব্যবহারকারী প্রসেসিং ক্ষমতা বেছে নেন।"},
      {"status":"done","category":"নিয়ন্ত্রণ","title":"Settings JSON export/import, সব সেটিংস reset এবং model cache মুছুন","detail":"কনফিগারেশন নিজের নিয়ন্ত্রণে রপ্তানি, ফেরত আনা বা মুছে ফেলা যায়।"},
      {"status":"done","category":"ব্যবহারযোগ্যতা","title":"English/বাংলা UI, light/dark theme, drag-drop ও clipboard paste, compare slider, keyboard shortcut","detail":"ছবি যোগ করা দ্রুত এবং UI-র ভাষা ও চেহারা ব্যবহারকারীর পছন্দমতো।"},
      {"status":"done","category":"কনফিগারেশন","title":"config/tools.json-এ tool registry — টুল যোগ বা বাদ দেওয়া কনফিগারেশন পরিবর্তন","detail":"Dashboard, settings schema ও docs একই source of truth থেকে তৈরি হয়।"},
      {"status":"done","category":"নিরাপত্তা","title":"Threaded WASM-এর জন্য COOP/COEP, কঠোর CSP, nosniff, path traversal guard এবং npm dependency ছাড়া চলা","detail":"আক্রমণের ক্ষেত্র কম; server-এ তৃতীয় পক্ষের npm package নির্ভরতা নেই।"},
      {"status":"done","category":"নির্ভরযোগ্যতা","title":"/api/health এবং request/inference counter-সহ structured server log","detail":"আলাদা metrics stack ছাড়াই শুরু থেকে পর্যবেক্ষণ করা যায়।"}
    ]
  },
  {
    "status": "done",
    "version": "v0.4",
    "subtitle": "মান · API · বিস্তার",
    "items": [
      {"status":"done","category":"বৈশিষ্ট্য","title":"দ্বিতীয় model: একই runtime-এ ২×/৪× ESPCN upscaler → Image Upscaler চালু","detail":"ORT plumbing পুনর্ব্যবহার করে; registry-তে পরিকল্পিত প্রথম টুল ছিল।"},
      {"status":"done","category":"মান","title":"সূক্ষ্ম চুলের জন্য server-mode alpha matting (guided filter refinement)","detail":"v0.3-এ decontamination এসেছে; server-এর guided filter চুল/লোমের প্রান্ত আরও নিখুঁত করে। ছবি পাঠাতে সম্মতি লাগে।"},
      {"status":"done","category":"API","title":"Inference API-তে URL থেকে ছবি আনা (SSRF guard-সহ)","detail":"v0.3-এ PNG decode এসেছে; URL input API ব্যবহারের শেষ সুবিধা যোগ করে।"},
      {"status":"done","category":"বৈশিষ্ট্য","title":"Server batch: headless pipeline-এর জন্য একাধিক ছবির ZIP endpoint","detail":"API ব্যবহারকারীর জন্য browser batch mode-এর সমতুল্য সুবিধা।"},
      {"status":"done","category":"মান","title":"CI-তে per-locale i18n gate: ব্যবহৃত প্রতিটি key EN ও BN-এ থাকতে হবে; user-facing toast-এ t() বাধ্যতামূলক","detail":"অনুবাদহীন key, hardcoded English toast ও অসমর্থিত data-i18n-* attribute এখন build ব্যর্থ করে।"}
    ]
  },
  {
    "status": "done",
    "version": "v0.3",
    "subtitle": "টুল · প্ল্যাটফর্ম · পরিমার্জন",
    "items": [
      {"status":"done","category":"বৈশিষ্ট্য","title":"ID Photo Maker — সাদা ব্যাকগ্রাউন্ডে passport/ID অনুপাত ও print-sheet layout; Background Remover cutout ব্যবহার করে","detail":"Segmentation-এর ফল দিয়ে ছবি composite করা হয়।"},
      {"status":"done","category":"বৈশিষ্ট্য","title":"Image Compressor — quality ও resize নিয়ন্ত্রণসহ client-side JPEG/WebP compression","detail":"সম্পূর্ণ browser-এ; model লাগে না। Quality slider, সর্বোচ্চ dimension, আগে/পরের ফাইলের মাপ দেখা যায়।"},
      {"status":"done","category":"বৈশিষ্ট্য","title":"Grayscale Converter — luminance/average/desaturation/channel mode ও invert","detail":"Canvas-এ সম্পূর্ণ browser-side রূপান্তর; model লাগে না।"},
      {"status":"done","category":"বৈশিষ্ট্য","title":"Rotate / Flip — ০°/৯০°/১৮০°/২৭০° ঘোরানো এবং আড়াআড়ি/লম্বালম্বি flip","detail":"Canvas-এ সম্পূর্ণ browser-side রূপান্তর; model লাগে না।"},
      {"status":"done","category":"বৈশিষ্ট্য","title":"Image Resizer — percentage/width/height/exact dimension এবং aspect lock","detail":"Canvas-এ সম্পূর্ণ browser-side resize; model লাগে না।"},
      {"status":"done","category":"বৈশিষ্ট্য","title":"Image Crop — percentage slider ও aspect-ratio preset (1:1, 4:3, 3:2, 16:9)","detail":"Canvas-এ সম্পূর্ণ browser-side crop; model লাগে না।"},
      {"status":"done","category":"বৈশিষ্ট্য","title":"Color Adjust — brightness/contrast/saturation/hue সমন্বয়","detail":"Canvas color matrix-এ সম্পূর্ণ browser-side; model লাগে না।"},
      {"status":"done","category":"বৈশিষ্ট্য","title":"Image Filters — sepia/invert/grayscale/blur/sharpen/emboss","detail":"Canvas filter-এ সম্পূর্ণ browser-side; model লাগে না।"},
      {"status":"done","category":"বৈশিষ্ট্য","title":"Text Overlay — font/color/size/position/stroke/opacity-সহ ছবিতে লেখা","detail":"Canvas-এ সম্পূর্ণ browser-side; model লাগে না।"},
      {"status":"done","category":"বৈশিষ্ট্য","title":"Border / Frame — color/width/rounded corner/inner border বিকল্প","detail":"Canvas-এ সম্পূর্ণ browser-side border; model লাগে না।"},
      {"status":"done","category":"বৈশিষ্ট্য","title":"Image Metadata / EXIF Reader — dimension, GPS, camera info, JSON export","detail":"Browser-side best effort; কিছু format-এর metadata পড়া নাও যেতে পারে বা লুকানো থাকতে পারে।"},
      {"status":"soon","category":"বৈশিষ্ট্য","title":"Face / Plate Blur — শেয়ারের আগে মুখ ও গাড়ির নম্বরপ্লেট blur","detail":"পরিকল্পিত ও বন্ধ; face ও plate detection এখনো তৈরি ও যাচাই করা দরকার।"},
      {"status":"soon","category":"গতি","title":"বড় ছবির tiled inference","detail":"৪০.০২ MP synthetic ONNX test পাস করেছে; ১৬০ MP যাচাই করা হয়নি। Server-এর default limit ১৬ MP; upscale ইনপুট ৫১২ px-এ সীমিত।"},
      {"status":"soon","category":"প্ল্যাটফর্ম","title":"Encrypted settings sync-সহ account","detail":"নিরাপদ পুনর্নকশা ও স্বাধীন পর্যালোচনা না হওয়া পর্যন্ত বন্ধ; সাধারণ JSON export encrypted নয়।"},
      {"status":"done","category":"প্ল্যাটফর্ম","title":"Plugin SDK — যাচাইকৃত runtime-এ third-party tool","detail":"POST /api/plugins/register, GET /api/plugins, DELETE /api/plugins/<id>, POST /api/infer/plugin/<id> — plugin ISNet-small-এ চলে এবং /api/tools-এ দেখা যায়।"},
      {"status":"done","category":"পরিকাঠামো","title":"নিজস্ব সার্ভারে চালানোর Docker image","detail":"Dockerfile ও .dockerignore — docker run -p 3000:3000 tools-ai দিয়ে এক কমান্ডে চালু।"},
      {"status":"soon","category":"মান","title":"স্বাধীন accessibility audit","detail":"Accessibility সুবিধা আছে, তবে WCAG AA compliance যাচাই করা হয়নি।"},
      {"status":"done","category":"মান","title":"ঐচ্ছিক performance telemetry","detail":"LocalStorage-এ inference/upscale/matting/decontamination সংখ্যা ও সময়; global settings-এ toggle, settings JSON-এ export। Browser-এর বাইরে পাঠানো হয় না।"}
    ]
  },
  {
    "status": "later",
    "version": "v0.5+",
    "subtitle": "অডিটের সুপারিশ ও বড় উদ্যোগ",
    "items": [
      {"status":"soon","category":"বৈশিষ্ট্য","title":"স্বাধীন privacy review ও detector coverage যাচাই না হওয়া পর্যন্ত Face / Plate Blur বন্ধ রাখা","detail":"Validation endpoint আছে, কিন্তু regional plate miss হওয়ায় successful response privacy protection-এর প্রমাণ নয়। অনুমোদিত detector/data provenance ও privacy review না হওয়া পর্যন্ত public upload বন্ধ থাকবে।"},
      {"status":"done","category":"বৈশিষ্ট্য","title":"Convert tool (PNG / JPEG / WebP / AVIF) এবং PDF ↔ image","detail":"ছবি/PDF ব্রাউজারেই প্রসেস হয়; format conversion, multipage PDF round-trip, raster output ও ZIP browser test-এ যাচাই করা। AVIF encoding browser-এর native support-এর ওপর নির্ভরশীল।"},
      {"status":"later","category":"গতি","title":"সম্ভব হলে WebGPU execution provider (jsep WASM build)","detail":"আধুনিক GPU-তে mask ১০× দ্রুত হতে পারে; স্বয়ংক্রিয়ভাবে WASM-এ ফিরে যাবে।"},
      {"status":"later","category":"স্থাপত্য","title":"12টি আলাদা page shell-এর বদলে একটি shared tool shell","detail":"অডিটে ১২টি পেজের markup drift পাওয়া গেছে; shared ui.js helper ইতিমধ্যে আলাদা করা হয়েছে।"},
      {"status":"later","category":"প্ল্যাটফর্ম","title":"Plugin run sandbox স্বাধীনভাবে পর্যালোচনা ও শক্ত করা","detail":"Plugin লেখার জন্য admin key লাগে; sandbox security-র স্বাধীন review বাকি।"},
      {"status":"later","category":"বিস্তার","title":"Offline-first install prompt এবং /api/docs-এ OpenAPI documentation","detail":"PWA বাস্তবে install করা সহজ হবে এবং API নিজে নিজে বোঝা যাবে।"}
    ]
  }
];
