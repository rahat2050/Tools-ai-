# Tools AI — Production ও manual QA checklist

এই checklist পূরণ না করে কোনো নির্দিষ্ট deployment, browser বা accessibility compliance যাচাই হয়েছে বলা যাবে না। স্থানীয় automated test production operator-এর settings, proxy, retention policy, browser/device বা আইনি review যাচাই করে না।

## A. Production deployment (প্রতি environment-এ পূরণ করুন)

- [ ] Canonical origin HTTPS URL হিসেবে `PUBLIC_ORIGIN`-এ সেট; trailing slash ছাড়া, real public host-এর সঙ্গে মেলে।
- [ ] `/robots.txt` এবং `/sitemap.xml` production host দিয়ে পরীক্ষা; sitemap-এ কেবল public, canonical page; placeholder/dev domain নেই।
- [ ] `/api/health` ও `/api/tools` সঠিক status/registry দেয়; Face / Plate Blur `planned` থাকে; account/backup UI disabled থাকে।
- [ ] Response headers (CSP, COOP/COEP, `X-Content-Type-Options`, Referrer-Policy, Permissions-Policy) HTTPS reverse proxy-র পরেও অক্ষত।
- [ ] Reverse proxy/client body, rate, timeout ও resource limits documented; `TOOLS_AI_ALLOW_PRIVATE_FETCH` production-এ enabled নয়।
- [ ] Plugin registration দরকার না হলে admin write surface disabled; দরকার হলে secret deployment secret store-এ, HTTPS-এ এবং operator-controlled process-এ রাখা।
- [ ] Operator privacy notice-এ hosting, proxy/application log কী ধারণ করে, log ও backup retention, support/contact এবং jurisdiction-সংশ্লিষ্ট বিবরণ যোগ করা হয়েছে। `/privacy.html` প্রযুক্তিগত সারাংশ; এটি ওই operator-specific notice-এর বিকল্প নয়।
- [ ] Server inference-এ source images পাঠানোর আগে consent দেখা যায়; consent বাতিল করলে ছবির request যায় না। Remove BG-এর Auto/Server behavior-ও পরীক্ষা।
- [ ] Fresh deploy ও service-worker upgrade-এর পর `/privacy.html` এবং local assets load হয়; stale cache কোনো ভুল privacy text দেখায় না।
- [ ] `PUBLIC_ORIGIN` ও hosting config-এর পরিবর্তন release/deploy record-এ নথিভুক্ত।

**Environment:** ____________________  
**Canonical origin:** ____________________  
**তারিখ / পরীক্ষক:** ____________________  
**ফল / follow-up:** ____________________

## B. Manual browser/device QA (release candidate-এ)

প্রতি browser-এ EN ও BN, light/dark, logged-out/no-account state দিয়ে পরীক্ষা করুন। কোনো বাস্তব private image QA fixture হিসেবে ব্যবহার করবেন না।

| ক্ষেত্র | পরীক্ষা | ফল / নোট |
|---|---|---|
| Mobile | 320px থেকে বড় ফোন প্রস্থ; portrait/landscape; page zoom 200%; horizontal overflow | |
| Touch | Dropzone/fallback file picker, sliders, Crop selection/resize, result actions, dialogs | |
| Keyboard | Skip link, tab order, Enter/Space, Escape, focus trap/return, visible focus, tool controls | |
| Screen reader | landmarks/headings, tool names/status/progress, errors, batch results, EN/BN names | |
| Browser | Chrome/Chromium, Firefox, Safari/WebKit-এ app boot ও core local conversion | |
| Local tools | select → preview/run → download; DevTools network-এ image bytes inference API-তে যায় না | |
| Server tools | consent prompt, cancel path, consented request, expected result/error; logs-এ source bytes নেই | |
| Privacy notice | `privacy.html`-এর links, translation, claims, local/server lists app behavior-এর সঙ্গে মেলে | |
| PWA | first-load caching, offline shell, update activation, old shell eviction | |
| ID Photo | সরকারি rule-compliance guarantee নয়—notice দৃশ্যমান | |
| Face / Plate Blur | planned/disabled; file input, paste/drop ও server processing public path থেকে অসম্ভব | |
| Account/backup | disabled; independent security sign-off না থাকলে কোনো enable action নেই | |

**Browser/device:** ____________________  
**তারিখ / পরীক্ষক:** ____________________  
**ফল / follow-up:** ____________________

## C. Automated local gates

```bash
npm run check
npm run check:openapi
npm run check:shell
npm install --no-save --no-audit --no-fund jsdom@24
npm test
PORT=3111 node server.js &
npm run check:pages
# Optional real Chromium checks; server must be running:
npm install --no-save --no-audit --no-fund playwright-core@1.49.1 @sparticuz/chromium@131.0.1 @axe-core/playwright@4.10.2
npm run test:browser
npm run benchmark:editor  # informational 12.58 MP Chromium timing + sampled process-tree RSS
```

Tests passing is not a declaration of WCAG compliance, legal compliance, detector accuracy, independent security approval, or production configuration correctness.
