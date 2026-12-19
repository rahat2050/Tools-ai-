# অডিট-ভিত্তিক সংশোধনের অগ্রগতি

> **ঐতিহাসিক implementation log:** নিচের phase/tally-গুলো সংশ্লিষ্ট পুরোনো কাজের সময়কার snapshot; বর্তমান page count, release status বা open issue-এর authority নয়। বর্তমান ১৯-page inventory ও দুই-ফেজ অবস্থা `docs/AUDIT-PLAN-BN-2026-12-16.md`-এ।

মূল `WEBSITE-REVIEW-BN-2026-12-12.md` পুরোনো commit-এর ঐতিহাসিক snapshot। নিচের তালিকা পরবর্তী পরিবর্তনের বর্তমান অবস্থা; এটিকে সব সম্ভাব্য ত্রুটি দূর হওয়ার নিশ্চয়তা হিসেবে পড়বেন না।

## সম্পন্ন

- **অ্যাকাউন্ট নিরাপত্তা:** ত্রুটিপূর্ণ crypto implementation সরিয়ে public account/backup API fail-closed করা হয়েছে। UI-ও বন্ধ; পুরোনো browser record মুছে ফেলা হয় না। সাধারণ settings JSON export যে encrypted নয় তা জানানো হয়।
- **Plugin ও rate limit:** plugin লেখা default-deny; operator key আবশ্যক। client-supplied forwarding header উপেক্ষা করা হয়। Reverse proxy-র পেছনে সব client একই socket-IP bucket ভাগ করবে; প্রকৃত per-client limit trusted proxy-তে স্থাপন করুন।
- **SSRF প্রতিরক্ষা:** URL-এর DNS ফলাফল পরীক্ষা করে সংযোগে সেই ঠিকানা pin করা হয়; প্রতিটি redirect পুনরায় যাচাই করা হয়। private fetch override কেবল test-এর জন্য, production-এ চালু করা যাবে না। নিরপেক্ষ পূর্ণ penetration test করা হয়নি।
- **Face/Plate Blur:** server prototype, raw-RGBA/PNG contract, bounded blur, model checksum এবং API regression test যোগ হয়েছে; কিন্তু public UI এখনো quality-gated ও বন্ধ। Face fixtures এবং Chinese plate fixtures কাজ করেছে, কিন্তু representative German plate fixtures-এ plate detector miss করেছে—তাই সাধারণ privacy protection হিসেবে এখনো প্রকাশ করা যাবে না।
- **Border এবং tool settings:** rounded clipping, inner-border clipping ও single/batch output ঠিক করা হয়েছে। অন্য সাতটি টুলেও single/batch একই image-processing পথ ব্যবহার করে; reset এখন সত্যিকারের dynamic control/state আপডেট করে এবং settings সংরক্ষিত থাকে। Crop সীমা, rotate-এর numeric angle, adjust-এর contrast midpoint, text opacity ও WebP quality সংশোধিত। Batch সীমার বার্তা, repeat run এবং thumbnail/resource পরিষ্কার উন্নত করা হয়েছে।
- **Remove Background:** local composite-এ ব্যাকগ্রাউন্ড ধরে রাখা, server-result format/size/background অনুযায়ী পুনরায় encode, server batch ও reset-এর পর preset control sync সংশোধন। কিছু server inference-সংশ্লিষ্ট setting বদলালে আবার run করার নির্দেশ দেখানো হয়।
- **Upscale ও ID Photo:** সার্ভারের সঙ্গে payload contract, নিয়ন্ত্রণ/ফল ও download প্রস্তুত হওয়ার আগে অপেক্ষা সংশোধন। Upscale-এ স্থির বর্গ output-এর বদলে overlap tile-এর সাহায্যে input অনুপাত, রঙের আনুমানিক পুনর্গঠন ও alpha বজায় রাখা হয়। মডেলটি কেবল luminance upscale করে; রঙের অংশ মূল input থেকে পুনর্গঠিত। ID Photo-র অসমর্থিত custom size option বাদ; passport compliance স্বয়ংক্রিয়ভাবে নিশ্চিত হয় না।
- **API/PWA/SEO:** অচেনা API-তে 404, পরিচিত route-এর ভুল method-এ 405 ও Allow; `/v1/`-এর WASM/runtime ফাইল পরিবেশন; ব্যর্থ asset cache না করা। sitemap `PUBLIC_ORIGIN` থাকলে সঠিক ডোমেইনে তৈরি হয়; অন্যথায় ভুল placeholder-এর বদলে robots sitemap ঘোষণা করে না। উৎপাদনে বাস্তব canonical origin অবশ্যই সেট করতে হবে। Docker healthcheck, কিছু বাংলা লেখা, labels, home manifest এবং upscale footer সংশোধন।
- **পরীক্ষা:** registry, model smoke, ১৬টি পেজের jsdom boot, account নিরাপত্তা, HTTP/SSRF, প্রকৃত model inference, AI request contract এবং পরিবর্তিত টুলগুলির single/batch/reset regression পরীক্ষা যোগ ও চালানো হয়েছে। Node 18.20.8 ও Node 22-এ regression suite পাস। jsdom-ভিত্তিক UI পরীক্ষায় canvas mock ব্যবহৃত হয়; পৃথক বাস্তব Chromium pixel পরীক্ষাও নিচে নথিভুক্ত।

## এখনো অসম্পূর্ণ বা deployment-নির্ভর

1. **অ্যাকাউন্ট/ব্যাকআপ এখনো বন্ধ।** নিরাপদ নতুন crypto design, data migration ও স্বাধীন review ছাড়া চালু করা যাবে না।
2. **Face/Plate Blur এখনো release-ready নয়:** OpenCV Zoo-এর LPD-YuNet মডেলটি মূলত Chinese plate-এ প্রশিক্ষিত; আমাদের representative German fixture-এ ৩টির ৩টিই miss হয়েছে। বিস্তৃত regional dataset, detector coverage, redistribution approval এবং independent privacy review ছাড়া public upload চালু করা যাবে না। বিস্তারিত `docs/PRIVACY-MODEL-VALIDATION.md`-তে।
3. `PUBLIC_ORIGIN` বাস্তব ডোমেইন দিয়ে deploy করতে হবে; proxy-র per-client rate limiting operator-কে সেট করতে হবে।
4. Chromium-এর স্বয়ংক্রিয় পরীক্ষা হয়েছে (বিস্তারিত নিচে); বাস্তব Firefox/Safari, মোবাইল ডিভাইস, screen reader, বিভিন্ন ক্যামেরার ছবি ও দীর্ঘমেয়াদি performance পরীক্ষা এবং স্বাধীন security audit এখনও বাকি। Upscale tile boundary, ফলের রঙ ও ID ছবির সরকারি নির্দেশনা বাস্তব ব্যবহারকারীর মাধ্যমে যাচাই করা প্রয়োজন।
5. বৃহত্তর modernization পরিকল্পনার shared page shell, আরও code deduplication, সম্পূর্ণ editor UX, documentation ও পর্যবেক্ষণ ব্যবস্থা এখনো ভবিষ্যৎ কাজ।

## পরবর্তী সংশোধন: Metadata পাঠক

- JPEG EXIF, PNG eXIf/tEXt ও WebP VP8/VP8L/VP8X/EXIF chunk পড়ার parser নতুন করে লেখা হয়েছে। TIFF-এর উভয় byte order, inline/offset value, nested EXIF/GPS এবং rational array-এর synthetic fixture যোগ করা হয়েছে। ত্রুটিপূর্ণ offset ও chunk সীমাবদ্ধভাবে পড়ে সতর্কতা দেখানো হয়।
- অসমর্থিত compressed/international PNG text, vendor data বা অন্য metadata অনুপস্থিত প্রমাণ হিসেবে দেখানো হয় না। এটি metadata removal বা privacy certification নয়। ব্যাচে প্রথম ১২টি ফাইলের সীমা, পৃথক failure এবং পুনরায় বাছাইয়ের ব্যবস্থা দেখানো হয়েছে।
- পুরোনো roadmap-এ accounts/encrypted sync, Face/Plate Blur, 160 MP tiled inference এবং WCAG audit সম্পর্কিত বিভ্রান্তিকর দাবিগুলো সংশোধন করা হয়েছে।
- পরীক্ষা synthetic binary fixtures ও jsdom ভিত্তিক; প্রকৃত ডিভাইসের বিভিন্ন camera metadata এবং browser accessibility/pixel verification এখনও প্রয়োজন।

- বড় ছবির tile পরিকল্পনায় এক দিক tile-এর চেয়ে ছোট হলে negative offset এবং বাইরের কিনারায় শূন্য blending weight সংশোধন; tile-পরিকল্পনার unit test যোগ। পরে ৪০.০২ MP synthetic input দিয়ে বাস্তব ONNX inference ও memory stress test করা হয়েছে; ১৬০ MP পরীক্ষা করা হয়নি।

## অতিরিক্ত সম্পন্ন: বাস্তব ব্রাউজার ও বড় ছবি

- বাস্তব headless Chromium-এ ১৬টি পেজ ৩২০px viewport-এ light/dark theme-এ axe ও horizontal-overflow পরীক্ষায় পাস। Global settings dialog-এ keyboard focus trap/return, বাংলা label, এবং একাধিক editor-এর বাস্তব canvas pixel, border PNG, batch ZIP ও offline ব্যবহার পরীক্ষা হয়েছে। স্বয়ংক্রিয় axe পাস WCAG compliance বা screen-reader পরীক্ষার সমতুল্য নয়।
- নিরাপত্তা নীতিতে প্রয়োজনীয় `blob:` ও `wasm-unsafe-eval` সীমিতভাবে অনুমোদন এবং browser WASM path ঠিক করায় batch ZIP ও local background-removal inference বাস্তবে কাজ করছে। Online ও cached offline — দুই ক্ষেত্রেই আসল ONNX model দিয়ে পরীক্ষা পাস। Browser cache থেকে ক্ষতিগ্রস্ত model reject এবং পুনরায় যাচাইকৃত download দিয়ে recovery-ও পরীক্ষিত।
- সার্ভার upload-এর আগে স্পষ্ট সম্মতি চাওয়া হয়; প্রত্যাখ্যান করলে ছবি পাঠানো হয় না। টুলের file replacement, clipboard, invalid batch আইটেম ও cleanup উন্নত হয়েছে।
- ২০০১×২০০০০ (৪০.০২ MP) synthetic input-এ ১১টি tile-এ আসল ONNX inference ৫৬.১ সেকেন্ডে সম্পন্ন, peak RSS আনুমানিক ১৭৭৯ MiB (পরিবেশভেদে ভিন্ন)। এটি এক ধরনের test image; ১৬০ MP বা বাস্তব ছবিতে মান/সীমা প্রমাণ করে না। Tiled mask-এর response dimensions ও native-resolution composition এবং original alpha ঠিক করা হয়েছে; tiled matting বর্তমানে 422 দিয়ে প্রত্যাখ্যান করে।
- Memory ঝুঁকি কমাতে server default image limit ১৬ MP, একসঙ্গে একটি inference request এবং upload deadline ৬০ সেকেন্ড; deployment operator প্রয়োজনে README-তে দেওয়া environment variables দিয়ে সতর্কভাবে বদলাতে পারবেন। Timeout/abort হলে tile কাজ পরবর্তী tile-এর আগে বন্ধ হয়; ইতোমধ্যে চলা ONNX call জোর করে বন্ধ করা যায় না।

- সর্বশেষ যাচাই: Node 18 ও 22-এ ২৬টি regression test, registry/model smoke, ১৬টি পেজের jsdom boot এবং উপরে বর্ণিত বাস্তব Chromium suite পাস। CI-তেও এগুলো চালানোর configuration যোগ করা হয়েছে; CI-এর remote run এই পরিবেশে দাবি করা হচ্ছে না।

## অতিরিক্ত সংশোধন: ID Photo ও Upscale active-state পরীক্ষা

- বাস্তব Chromium এবং production CSP-তে ID Photo-র `fetch(data:...)` ব্যর্থ হচ্ছিল; CSP শিথিল না করে canvas থেকে সরাসরি Blob encoding ব্যবহার করা হয়েছে। JPEG ও PNG ছবি এবং ২৪৮০×৩৫০৮ JPEG print sheet-এর প্রকৃত download, file signature ও dimensions আসল server inference দিয়ে পরীক্ষা হয়েছে। ছবির tab ও sheet tab থেকে সংশ্লিষ্ট ফাইল ডাউনলোড হয়। Print sheet-এ উপযুক্ত paper size ও বাস্তব মাপ যাচাইয়ের সতর্কতা যোগ করা হয়েছে; এটি সরকারি compliance নিশ্চিত করে না।
- Result preview-র বাংলা/ইংরেজি alt ও সক্রিয় result/sheet অবস্থায় axe পরীক্ষা, object URL cleanup, ছবি paste এবং settings সংরক্ষণ/reset যোগ হয়েছে। ID Photo ও Upscale-এ inference চলাকালে অন্য ছবি প্রত্যাখ্যান করে অপেক্ষার বার্তা দেখানো হয়; বিলম্বিত real network response দিয়ে এই race পরীক্ষা হয়েছে। পূর্বে শুরু হওয়া image decode-ও নতুন inference চালু হলে invalidated হয়। এটি server-side চলমান inference বাতিল করার দাবি নয়।
- সর্বশেষ Chromium suite পাস; active অবস্থায় আপাতত axe violation পাওয়া যায়নি। এগুলো বাস্তব Firefox/Safari, screen reader, মোবাইল ডিভাইস বা biometric/পাসপোর্ট-মান যাচাইয়ের বিকল্প নয়।

## অতিরিক্ত server resource ও image-decoder hardening

- PNG-র declared dimensions থেকে সর্বোচ্চ inflate size নির্ধারণ করা হয়েছে, ফলে অতিরিক্ত expansion-যুক্ত PNG এখন HTTP 400 পায়। ১৬-bit sample-এর high byte, কম bit-depth-এর padded scanline ও grayscale scaling এবং grayscale/RGB transparency সংশোধন করা হয়েছে। JPEG-এ dimensions, component ও sampling যাচাই এখন বড় coefficient allocation-এর **আগে** হয়; segment ও scan সংখ্যাও সীমাবদ্ধ। Synthetic malformed fixture এবং প্রকৃত baseline/progressive JPEG fixture দিয়ে পরীক্ষা যোগ হয়েছে। PNG CRC যাচাই হয় না; এই decoder-গুলো স্বাধীন security audit-এর বিকল্প নয়।
- Server batch-এর সফল output-গুলোর cumulative pixel budget default ১৬ MP; বাদ পড়া আইটেম `errors.json`-এ দেখানো হয়। এটি পৃথক image decode-এর memory limit নয়। Inference timeout বা client disconnect-এর পর চালু native call শেষ না হওয়া পর্যন্ত admission slot ধরে রাখা হয়; queued/tiled/upscale/batch কাজ সুযোগমতো cancellation দেখে। Native ONNX call জোর করে থামানো যায় না; URL-fetch cancellation নিয়ে নিচের পরবর্তী সংশোধন দেখুন।
- সীমা ও configuration `README.md`-এ দেওয়া আছে। Real Firefox/Safari বা মোবাইল browser এই sandbox-এ পাওয়া যায়নি, তাই সেই পরীক্ষা সম্পন্ন দাবি করা হচ্ছে না।

- সর্বশেষ যাচাই: Node 18 ও 22-এ ৩৭টি regression test এবং নতুন server process-এ সম্পূর্ণ Chromium suite পাস; ঠান্ডা model load-এ ১০০ ms timeout দিয়ে বাস্তবে 504-এর পর admission 503 পাওয়া গেছে।

## Background Remover ও URL-fetch পরবর্তী সংশোধন

- Local WASM-এ matting কার্যকর ছিল না। এখন matting চালাতে স্পষ্টভাবে Server mode বেছে নিতে হয়; server upload-এর সম্মতি ছাড়া ছবি পাঠানো হয় না। Auto বা Local-এ matting নির্বাচন করে run করলে কারণ দেখানো হয়, ভুলভাবে সফল ফল দেখানো হয় না।
- Single/batch inference চলাকালে settings, preset, reset ও download নিয়ন্ত্রণ লক থাকে; চলমান কাজের মধ্যে নতুন ছবি প্রত্যাখ্যান হয় এবং পূর্বে শুরু হওয়া decode আর চলমান ছবিকে প্রতিস্থাপন করতে পারে না। Server-composited ফলের mask setting বদলালে পুরোনো download ও batch output বাতিল করে পুনরায় run করতে বলা হয়। Batch re-render-এর stale completion ও download format mismatch রোধ করা হয়েছে।
- URL fetch-এ DNS, redirect ও response মিলিয়ে একটি deadline; client disconnect হলে সক্রিয় upstream HTTP request বন্ধ হয়। ইতোমধ্যে শুরু হওয়া OS DNS lookup বাধ্যতামূলকভাবে থামানো যায় না। Test-only local upstream দিয়ে redirect deadline, disconnect এবং inference slot মুক্ত হওয়া যাচাই হয়েছে; production-এ private-fetch override চালু করা যাবে না।
- Headless Chromium-এ বাস্তব local/server inference, server-only matting, consent, in-flight lock, stale-result invalidation ও active-state axe পরীক্ষা করা হয়েছে। এটি বাস্তব ফোন, Firefox/Safari বা screen-reader পরীক্ষার বিকল্প নয়।
- সর্বশেষ যাচাই: Node 18 ও 22-এ ৩৮টি regression test, registry/model smoke, ১৬-পেজ boot এবং নতুন server process-এ Chromium suite পাস।

## Editor batch এবং Crop preset

- নয়টি client-side editor-এর batch চলাকালে settings, preset, reset ও ZIP নিয়ন্ত্রণ lock থাকে; আংশিক/পুরোনো ফল ডাউনলোড করা যায় না। Settings পরিবর্তনের পর পুরোনো batch output বাতিল করে আবার run করতে বলে; batch-এর queued/processing/error ও download/remove label বাংলাতেও দেওয়া হয়েছে। Batch চলাকালে sidebar keyboard দিয়ে scroll করা যায়।
- Single editor-এ format বা অন্য setting বদলে নতুন encode শেষ হওয়ার আগে পুরোনো blob আর ডাউনলোড করা যায় না। পূর্বে তৈরি হতে থাকা encode-ও বাতিল ফল হিসেবে উপেক্ষা হয়। বাস্তব Chromium-এ PNG-কে ভুল `.jpg` নামে ডাউনলোড হওয়ার সমস্যা পুনরুৎপাদন ও সংশোধন পরীক্ষা করা হয়েছে।
- Crop-এর ঘোষিত 1:1, 4:3, 3:2 ও 16:9 preset বোতাম অনুপস্থিত ছিল; এখন আছে। Single ও ভিন্ন আকারের batch ছবিতে প্রতিটি ছবির জন্য center crop আলাদাভাবে গণনা হয়; মাপ পূর্ণ পিক্সেলে round হয়। Crop slider বদলালে আবার manual mode হয়। নির্বাচিত preset চলতি পেজ সেশনের, সংরক্ষিত global setting নয়।
- ১০টি editor/metadata পেজের single ও batch active state ৩২০px Chromium-এ axe এবং horizontal overflow দিয়ে যাচাই করা হয়েছে; running ও completed batch এবং বাংলা batch label-ও পরীক্ষিত। এটি screen reader বা বাস্তব মোবাইল/Firefox/Safari পরীক্ষার বিকল্প নয়।
- সর্বশেষ যাচাই: Node 18 ও 22-এ ৩৯টি regression test, model smoke ও পূর্ণ Chromium suite পাস।

## Batch মেমরি ও Metadata সীমা: সর্বশেষ কাজ

- নয়টি সাধারণ editor এবং পৃথক Background Remover batch এখন সব পূর্ণ-আকারের decoded input ধরে রাখে না: নির্বাচনের পরে source file ও thumbnail থাকে; প্রতিটি input প্রক্রিয়াকরণ বা Background Remover-এর ফল পুনর্গঠনের সময় decode করে শেষে bitmap বন্ধ করা হয়। দ্রুত settings পরিবর্তনে পুরোনো re-render-এর ফল উপেক্ষা হয়, update শেষ না হওয়া পর্যন্ত batch download ও run বন্ধ থাকে। ব্যর্থ আইটেমের তথ্য দেখানো হয়। Background Remover-এর mask/composited result, output blob, canvas ও browser-এর অভ্যন্তরীণ allocations এখনও মেমরি নিতে পারে; decode-এর পরই pixel dimensions পরীক্ষা হয়। সমান্তরাল বা প্রতিস্থাপিত selection-এ সাময়িক বাড়তি memory লাগতেও পারে।
- Metadata tool ৬৪ MiB-এর বেশি পৃথক ফাইল পড়ার আগেই প্রত্যাখ্যান করে। Parser সর্বাধিক ৪০৯৬ segment, ৮টি EXIF block, ১২৮টি PNG text field, প্রতি text value-তে ৪০৯৬ অক্ষর এবং ৩২টি পৃথক warning (পরে suppression notice) রাখে; সীমার কারণে তথ্য বাদ পড়তে পারে বলে সতর্ক করে। Metadata না দেখানো মানেই তা নেই বা ছবি privacy-safe, এমন নিশ্চয়তা নয়।
- বাস্তব headless Chromium-এ সাধারণ Border editor-এ ১২টি synthetic ২০০০×২০০০ ছবির batch-এ সর্বোচ্চ একটি tracked bitmap সক্রিয় ছিল এবং সব ২৪টি decode বন্ধ হয়েছে; sampled browser-descendant RSS peak প্রায় ৪৫৩ MiB। Background Remover-এ দুটি ছোট synthetic ছবির বাস্তব server inference ও JPEG re-render-এ একটি source bitmap একবারে সক্রিয় ছিল, ছয়টি source decode-ই বন্ধ হয়েছে এবং ফাইল signature মিলেছে। এগুলো নির্দিষ্ট synthetic পরীক্ষা; বাস্তব ডিভাইসের memory limit, ছবির গুণমান বা ১৬০ MP সক্ষমতার প্রমাণ নয়।
- সর্বশেষ সম্পূর্ণ যাচাই: Node 18 ও Node 22-এ ৪১/৪১ regression, registry, ১৬-পেজ jsdom boot, model smoke, `git diff --check` এবং পূর্ণ Chromium suite পাস। আগের সমান্তরাল resource-intensive test run-এ browser inference timeout ও preview server বন্ধ হয়েছিল; নতুন server-এ serial Chromium run পাস করেছে। Remote CI, Firefox/Safari, screen reader, বাস্তব মোবাইল ও স্বাধীন security review এখনও সম্পন্ন হয়নি।

## ফেজ ১ — সংশোধন ও সত্যতা (১৬ ডিসেম্বর ২০২৬)

`docs/AUDIT-PLAN-BN-2026-12-16.md`-এর পরিকল্পনার প্রথম ফেজ; কাঠামো/আর্কিটেকচার অপরিবর্তিত রেখে শুধু সংশোধন ও CI গেট।

- **বাংলা অনুবাদ ঘাটতি:** ব্যবহৃত ৫টি কী-তে BN অনুবাদ যোগ — `cc.batch.title/runAll/zip` (কম্প্রেসের ব্যাচ প্যানেল), `status.idle`/`status.error` (সব এডিটরের স্ট্যাটাস লাইন)। কম্প্রেসের `cc.batchLoaded` বার্তাও নতুন «সব চালু করুন» বোতামের সঙ্গে মিলিয়ে সংশোধন।
- **বাংলা টাইপো:** `টেক্সত`→`টেক্সট` (৪ জায়গা), `নিখিল মাত্রা`→`নির্দিষ্ট মাত্রা`, `সার্ভার মোড়ে`→`সার্ভার মোডে`, এবং `config/tools.json` crop-এর বাম হিন্ট `বন ডান প্রান্ত`→`বাম প্রান্ত (%)`।
- **Hardcoded ইংরেজি বার্তা:** ১৩টি JS ফাইলের ৩৫টি toast call site i18n key-এ রূপান্তর (`err.encode`, `err.failed`, `err.loadTool`, `err.registry`, `err.boot`, `md.limit12`, `md.readErr`), প্রতিটির EN+BN অনুবাদ সহ; metadata-র তিনটি ভেতরে-লেখা `getLang()` ternary-ও কী-ভিত্তিক।
- **CI গেট (নতুন, ইচ্ছাকৃত ভাঙা চারটি নেগেটিভ টেস্টে যাচাইকৃত):** `check-registry.mjs` এখন (১) প্রতিটি ব্যবহৃত কী EN **ও** BN — দুই লোকেলেই থাকতে হবে; (২) BN মানে বাংলা লিপি না থাকলে (EN-এ ল্যাটিন অক্ষর থাকলে) ব্যর্থ; (৩) `toast('…')`/`|| '…'` fallback/inline locale ternary নিষিদ্ধ; (৪) sweep প্রয়োগ না করে এমন `data-i18n-*` অ্যাট্রিবিউট নিষিদ্ধ; (৫) `notifyStatus(` কী-ও স্ক্যান হয়; (৬) কমেন্টের ভেতরের উদাহরণ (`t('X')`) বাদ দেওয়া হয়।
- **SEO/PWA:** `index.html`-এ বর্ণনামূলক `<title>`, og/twitter ট্যাগ ও theme-color যোগ (১৫টি পেইজে আগেই ছিল); SW `SHELL_VERSION` v16→v17; service-worker টেস্টের ক্যাশ ফিক্সচার এখন `sw.js` থেকে ভার্সন ডাইনামিকভাবে পড়ে (ভবিষ্যতে বাম্পে টেস্ট ভাঙবে না)।
- **ডকুমেন্ট সিঙ্ক:** IMPROVEMENTS #১৫ (CI বর্ণনা), #৫০ (border pixel test — আসলে শিপড, ✅), নতুন #৪৮b; roadmap.html-এ CI লেখা হালনাগাদ, border pixel test থেকে Later→Shipped সরানো ও i18n-gate আইটেম যোগ।
- **PR #১০ (`arena/94f398ef`):** main-এর সঙ্গে কোনো merge base নেই (আলাদা ইতিহাস), merge DIRTY/দ্বন্দ্বপূর্ণ, ১১ ডিসেম্বর থেকে স্থবির এবং তার প্রধান কাজ পরবর্তী PR #১১/#১২-তে মার্জ হয়ে গেছে — তাই বন্ধ করা হয়েছে (প্রয়োজনে পুনরায় খোলা যাবে)।

- সর্বশেষ যাচাই: `check-registry` (নতুন গেটসহ), ৪১/৪১ regression, ১৬-পেজ jsdom boot এবং পূর্ণ Chromium suite (axe/pixel/offline/ONNX/batch/upscale/ID-photo) পাস; BN মানগুলো `t()` দিয়ে সরাসরি যাচাই করা হয়েছে। Node 22-এ চালানো; CI-তে Node 18/22 দুটোতেই চলবে।

## ফেজ ২ — কাঠামো, ব্যাচ ও পৃষ্ঠা-অভিজ্ঞতা (১৬ ডিসেম্বর ২০২৬)

`docs/AUDIT-PLAN-BN-2026-12-16.md`-এর ফেজ ২-এর local কাজ সম্পন্ন। Remote CI এই branch push না হওয়া পর্যন্ত যাচাই হয়নি। পরবর্তী ব্যবহারকারী নির্দেশে ফেজ ৩-এর নিরাপদ subset (৩.২ এবং ৩.৩-এর editor work) অনুমোদিত হয়েছে; সব Phase 3 কাজ শেষ হয়েছে এমন দাবি নয়।

- **i18n পুনর্গঠন:** ৪২৮টি মৃত key বাদ দিয়ে `public/js/i18n.en.js` ও `i18n.bn.js`-এ প্রাথমিক split-এ ২৯৩টি করে key ছিল; পরের shell/batch/error/404 feature-এর ২৪টি key যোগ হয়ে এখন ৩১৭টি করে আছে এবং দুই locale-এর key set একই। `i18n.js` এখন import, normalization ও পুরোনো API-র পাতলা facade। Registry gate indirect dotted-literal use এবং dead-key corpus-ও ধরে; negative test-এ মৃত key ও `mkRow()`-এর মাধ্যমে ব্যবহৃত en-only key ধরা পড়েছে।
- **Shared UI:** ১১টি editor module থেকে অভিন্ন `toast`, `setStatus`, `setProgress`, `formatBytes`, `sweepI18n` ও `bootChrome` `public/js/ui.js`-এ নেওয়া হয়েছে। Per-tool `download`, `loadFile` validation এবং `boot` wiring স্থানীয় রাখা হয়েছে—এগুলো একরকম নয়। সরানো ফাংশনের মোট source line আগে/পরে `git diff`-এ যাচাই করা হয়েছে।
- **Shell consistency:** `scripts/check-shell.mjs` এখন ১৮টি পেজে doctype/lang, viewport/description/theme-color, skip link, main landmark, labelled navigation, toggles, toast region, footer ও `data-i18n`-এর English fallback পরীক্ষা করে। Roadmap-এর EN/BN section/item count, order, status এবং বাংলা script-ও যাচাই হয়। একটি ভাঙা roadmap nav-এর negative run gate-এ ধরা পড়ে। এটি markup-কে shared template-এ একত্র করেনি; সেই backlog আলাদা খোলা আছে।
- **শেল drift ঠিক করা:** tool footer-গুলো একই `footer.model` key-তে ভুল model text পেত; tool-ভিত্তিক footer key যোগ হয়েছে। Border/Text Overlay/Upscale button এবং Metadata drop-area fallback registry-র English মানের সঙ্গে মিলেছে; Compress ও Face Blur-এর আরও দুই fallback mismatch ঠিক হয়েছে। Roadmap nav-এ `aria-label` যোগ হয়েছে।
- **ID Photo ও Upscale batch:** multiple file selection/drop হলে existing batch queue ব্যবহার করে ক্রমানুসারে একেকটি source decode, server-consent gate, per-item status/result এবং ZIP download হয়; queue limit ১২। Settings পরিবর্তনে stale result invalidation shared batch module সামলায়। Chromium-এ দুই tool-এর multi-file run ও ZIP-ready state পরীক্ষা হয়েছে; server response browser route দিয়ে fixture-এ mock হলেও single-item server inference আলাদাভাবে বাস্তবভাবে পরীক্ষা করা হয়েছে।
- **Loading ও runtime error:** Dashboard card এবং schema controls-এ skeleton; editor modules-এ loading status আগে থেকেই ছিল। Shared `ui.js` error boundary uncaught exception/unhandled rejection-এ localized `role=alert` page banner দেখায়। Registry fetch ব্যর্থ হলেও Dashboard/AI pages-এ দৃশ্যমান alert যোগ হয়েছে। Browser suite-এ skeleton clear ও synthetic runtime error/axe পরীক্ষা হয়েছে।
- **Styled 404:** `public/404.html` ও i18n-aware page script যোগ; অজানা static route-এ server এখন branded HTML-টি HTTP 404 status-সহ পরিবেশন করে (HEAD-ও 404)। `/api/*`-এর 404 JSON আগের মতোই JSON থাকে। Direct template ও missing route—দুটিই shell/boot/axe suite-এ আছে; sitemap-এ 404 ঢোকেনি।
- **Performance:** `server.js`-এর existing on-demand gzip set-এ `.mjs` যোগ; `.wasm` binary অপরিবর্তিত। HTTP test lazy-loaded 77 KB ORT module-এর `Content-Encoding: gzip`, `Vary: Accept-Encoding` ও decompressed body যাচাই করে। Precompressed output, ৪০% first-visit reduction বা lazy-load redesign দাবি করা হচ্ছে না।
- **দ্বিভাষিক roadmap:** ৫৩টি shipped/soon/later item ছয়টি section-এ `roadmap-data.en.js` ও `.bn.js` থেকে render হয়। EN/BN data structure gate-এ সমান; browser test দুই ভাষায় item count ও axe যাচাই করে।
- **CI / PR #১৩:** PR #১৩ ইতিমধ্যে merged ছিল, কিন্তু run `49915064023`-এর browser check failure-টি rerun করতে GitHub বাধা দিয়েছে (“workflow file may be broken”); Actions log host এই sandbox-এ পৌঁছানো যায়নি। তাই ওই historical run সবুজ দাবি নয়। বর্তমান branch-এর সম্পূর্ণ Chromium suite local-এ পাস করেছে এবং নতুন branch CI run `50075959653`-এ browser job-সহ সব ৫টি job সফল।

### এই ফেজের স্থানীয় যাচাই

- `check-registry.mjs` — PASS; dead/indirect i18n negative cases-ও চালানো হয়েছিল।
- `npm run check:shell` — ১৮ page, EN/BN roadmap invariants PASS; broken-nav negative test ধরা পড়ে।
- `npm test` — ৫১/৫১ PASS।
- `BASE_URL=http://127.0.0.1:3000 node scripts/check-pages.mjs` — ১৮/১৮ PASS।
- `PORT=3111 node server.js`-সহ `npm run test:browser` — ১৮ page axe/overflow, runtime boundary, bilingual roadmap, offline boot, browser ONNX module/model integrity + cached runtime availability, real server inference, editor batches, ID Photo/Upscale batches সহ সব PASS। Browser test shared runner-এ duplicate local-WASM session চালায় না; model checksum/cache এবং runtime offline cache পরীক্ষা করে।
- সম্পূর্ণ syntax sweep ও `git diff --check` — PASS।

এই যাচাই বাস্তব Firefox/Safari, screen reader, ফোন/মোবাইল ডিভাইস, passport-photo-এর সরকারি compliance বা স্বাধীন security review-এর বিকল্প নয়।
ধীন security review-এর বিকল্প নয়।

## ফেজ ৩.১ — Face/Plate Blur validation harness (প্রস্তুতিমূলক, অসম্পূর্ণ)

ব্যবহারকারী Phase 3 এগিয়ে নিতে বলেছেন; এই মুহূর্তে অনুমোদিত detector model বা dataset workspace-এ নেই। তাই production detector যোগ/চালু করা হয়নি। `config/tools.json`-এ tool `planned`, UI upload disabled এবং `/api/infer/face-blur` HTTP 501-ই থাকে।

- `scripts/benchmark-detector.mjs` যোগ: externally supplied JSON annotation ও adapter দিয়ে face/plate-এর class-wise TP/FP/FN, precision, recall, F1; IoU threshold-এ one-to-one maximum matching; negative image-এ false positive গণনা; ঐচ্ছিক minimum recall release gate। কোনো image/model data repo-তে যোগ হয়নি।
- Synthetic geometry/adapter unit test যোগ হয়েছে (`tests/face-blur-benchmark.mjs`): matching, duplicate/negative false positive, false negative এবং malformed labels/boxes। এগুলো benchmark গণনা যাচাই করে—বাস্তব detector accuracy নয়।
- `docs/FACE-BLUR-VALIDATION.md`-এ benchmark format, privacy/release gate এবং model provenance লেখা হয়েছে। OpenCV Zoo-র YuNet README + directory MIT license দেখা হয়েছে; YuNet face-only। 2023 ONNX ফাইলটি Git LFS pointer (SHA-256 `8f2383e4dd3cfbb4553ea8718107fc0423210dc964f9f4280604804ed2552fa4`, 232,589 bytes); sandbox redirect করা media host পৌঁছাতে পারে না, তাই model binary load/test হয়নি। প্লেট ডিটেক্টর ও licensed/approved benchmark dataset এখনো দরকার।
- এই harness যোগ করার সময় `npm test` ৪৪/৪৪ PASS ছিল; বর্তমান PR scope-এ ৫১/৫১ PASS। Browser smoke-এ planned tool-এর file input disabled থাকা assert করা হয়েছে। বাস্তব detection/false-positive benchmark, privacy review এবং activation এখনও বাকি।

পরবর্তী বাস্তব ধাপ: ব্যবহারকারী-approved, ONNX Runtime-compatible face ও plate model binaries, model licenses/attribution, adapter I/O contract এবং consent/license-সহ labeled benchmark dataset workspace-এ সরবরাহ করা। কোনো sensitive test image Git-এ commit করা হবে না।


## ফেজ ৩.২–৩.৩ — নিরাপদ subset (PR scope)

- **Converter/PDF (৩.২):** `convert` registry ও EN/BN UI; PNG/JPEG/WebP রূপান্তর, image→multi-page PDF এবং local PDF.js rasterization→PNG/JPEG/WebP। PDF/image bytes browser-এই থাকে; Chromium network-spy test-এ conversion চলাকালে API call/upload নেই। PDF.js 4.10.38 Apache-2.0 assets local/cache করা। AVIF target native canvas encoder সমর্থন করলে কাজ করে; অসমর্থিত browser-এ স্পষ্ট failure দেখায়—সর্বত্র AVIF encoder থাকার দাবি নয়।
- **Interactive editors (৩.৩-এর অংশ):** Crop-এ pointer drag-select/move/resize, keyboard nudge, undo/redo, live announcement এবং আগের before/after view। Compress, Grayscale, Rotate, Resize, Adjust, Filter, Text Overlay ও Border-এ settings-only bounded Undo/Redo; Ctrl+Z/Ctrl+Shift+Z/Ctrl+Y; history source bitmap সংরক্ষণ করে না, নতুন image load-এ reset এবং batch mode-এ disabled। All-specialized-tool parity এখনও অসম্পূর্ণ।
- **Responsive/PWA:** ছোট পর্দায় tool sidebar আর sticky হয়ে preview-এর ওপর পড়ে না। Service-worker shell version `v29`, history module precache-এ।
- **Local validation:** `npm test` 51/51; `npm run test:browser` (18 pages; crop pixels/history, Resize history, converter/PDF round-trip, accessibility/offline workflows); registry/i18n, shell, page boot, syntax සහ `git diff --check` pass.
- **Scope/gates:** এই PR-এ converter ও যাচাইকৃত editor subset; Phase 3 সম্পূর্ণ নয়। Face/Plate Blur `planned`, public upload disabled; server endpoint validation prototype, detector coverage/provenance/privacy review gate পূরণ না হওয়া পর্যন্ত public UI fail-closed থাকবে। Account/backup disabled—independent security sign-off ছাড়া বদলাবে না। Privacy/FAQ/About, WebGPU/performance ও OpenAPI/metrics এই PR-এ নেই।
