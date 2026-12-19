# Phase 2 release notes / ফেজ ২-এর প্রকাশ-নোট

**Scope:** locally implemented Phase 2 changes in this repository. This is not a production deployment sign-off.

## English

- Added task-first dashboard shortcuts and bilingual category filtering for AI/portrait, editing, file conversion, and metadata tools.
- Added bilingual privacy, FAQ, About, and API reference pages. The API reference is generated from the checked-in OpenAPI 3.1 document; sensitive Face / Plate Blur remains explicitly validation-only and deprecated.
- Improved selected editor history settings coverage and resize resampling-quality control. Image-size targeting for JPEG/WebP uses bounded quality search and clearly reports when a target cannot be met; batch output carries a per-file warning.
- Added explicit format guidance: PNG is lossless, JPEG removes transparency, and WebP/AVIF encoding depends on the browser. ID-photo presets are approximate pixel templates, not a guarantee of government or application compliance.
- Added an optional Chromium editor benchmark (`npm run benchmark:editor`, with the app server running). It reports decode/draw/encode timings for a 12.58 MP image. One sandbox run: 100/112/120 ms decode, 9.3/7.5/9.4 ms draw, and 315/339/358 ms WebP encode; sampled Chromium-process-tree peak RSS was about 524 MiB. These are environment-specific samples, not performance guarantees. RSS is sampled every 100 ms, excludes the app server, and can miss brief peaks.
- Existing workload safeguards remain: image/PDF pixel ceilings, sequential batch decoding, lazy PDF.js loading, and WASM inference fallback. WebGPU is not enabled: no benchmarked, integrity-pinned WebGPU runtime/provider path is established here. Avoiding an unverified acceleration path is intentional.

## বাংলা

- কাজ-ভিত্তিক ড্যাশবোর্ড শর্টকাট এবং AI/প্রতিকৃতি, ছবি সম্পাদনা, ফাইল রূপান্তর ও মেটাডেটা টুলের দ্বিভাষিক বিভাগ-ফিল্টার যোগ হয়েছে।
- দ্বিভাষিক গোপনীয়তা, FAQ, About ও API reference পৃষ্ঠা যোগ হয়েছে। API reference যাচাইকৃত OpenAPI 3.1 নথি থেকে তৈরি হয়; Face / Plate Blur স্পষ্টভাবে validation-only ও deprecated—ব্যবহারকারীর গোপনীয়তা সুরক্ষার জন্য এটি চালু নয়।
- নির্বাচিত editor history পরীক্ষা ও resize resampling-quality control উন্নত হয়েছে। JPEG/WebP-এর target-size workflow সীমাবদ্ধ quality search ব্যবহার করে; লক্ষ্য পূরণ না হলে জানায় এবং batch-এ সংশ্লিষ্ট ফাইলের পাশে সতর্কতা দেখায়।
- ফরম্যাটের নির্দেশনা স্পষ্ট: PNG লসলেস, JPEG স্বচ্ছতা বাদ দেয়, আর WebP/AVIF encoding ব্রাউজার-সমর্থনের ওপর নির্ভরশীল। ID-photo preset আনুমানিক pixel template—সরকারি/আবেদন-সংক্রান্ত নিয়ম মেনে চলার নিশ্চয়তা নয়।
- সার্ভার চালু রেখে `npm run benchmark:editor` চালালে ঐচ্ছিক Chromium benchmark 12.58 MP ছবির decode/draw/encode সময় জানায়। এই sandbox-এ একটি run-এ যথাক্রমে decode 100/112/120 ms, draw 9.3/7.5/9.4 ms এবং WebP encode 315/339/358 ms হয়েছে; Chromium process-tree-এর sampled peak RSS প্রায় 524 MiB। এগুলো পরিবেশ-নির্ভর নমুনা, performance guarantee নয়। প্রতি 100 ms-এ RSS নেওয়া হয়েছে, app server বাদ এবং সংক্ষিপ্ত peak বাদ পড়তে পারে।
- বিদ্যমান pixel ceiling, একবারে একটি batch bitmap decode, lazy PDF.js loading এবং WASM inference fallback বজায় আছে। WebGPU সক্রিয় করা হয়নি: যাচাইকৃত runtime/provider, integrity pin ও benchmark-সহ fallback পথ এখানে প্রতিষ্ঠিত নয়। অপরীক্ষিত acceleration path না চালানোটি ইচ্ছাকৃত।

## Local acceptance / স্থানীয় গ্রহণযোগ্যতা

`npm run check`, `npm run check:shell`, `npm run check:pages`, `npm run check:openapi`, `npm test`, `npm run test:browser`, `npm run benchmark:editor`, syntax checks, and `git diff --check` are the local gates. These do not replace physical-device, Firefox/Safari, screen-reader, independent security, or deployment-owner QA.
