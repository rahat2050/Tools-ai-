/* Real Chromium regression: browser pixels, keyboard, mobile layout, PWA and axe.
   Test-only dependencies: playwright-core@1.49.1 @sparticuz/chromium@131.0.1 @axe-core/playwright@4.10.2 */
import assert from 'node:assert/strict';
import { readdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { brotliDecompressSync } from 'node:zlib';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import chromiumPackage from '@sparticuz/chromium';
import { chromium } from 'playwright-core';
import AxeBuilder from '@axe-core/playwright';

const base = process.env.BASE_URL || 'http://127.0.0.1:3111';
const require = createRequire(import.meta.url);
const libs = mkdtempSync(path.join(tmpdir(), 'toolsai-chromium-'));
let browser;
try {
  // The npm distribution contains the required NSS/NSPR libraries for minimal Linux images.
  const dir = path.dirname(require.resolve('@sparticuz/chromium/package.json'));
  const archive = brotliDecompressSync(readFileSync(path.join(dir, 'bin', 'al2023.tar.br')));
  const extracted = spawnSync('tar', ['xf', '-', '-C', libs], { input: archive });
  if (extracted.status !== 0) throw new Error('Failed to extract Chromium test libraries');
  const env = { ...process.env, LD_LIBRARY_PATH: `${path.join(libs, 'lib')}:${process.env.LD_LIBRARY_PATH || ''}` };
  browser = await chromium.launch({ executablePath: await chromiumPackage.executablePath(), args: ['--no-sandbox', '--disable-dev-shm-usage'], env, headless: true });
  const context = await browser.newContext({ viewport: { width: 320, height: 844 } });
  let page = await context.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const routes = ['/', '/roadmap.html', '/privacy.html', '/faq.html', '/about.html', '/api-docs.html', '/404.html', ...readdirSync('public/tools').filter(f => f.endsWith('.html')).map(f => `/tools/${f}`)];
  for (const route of routes) {
    const response = await page.goto(base + route, { waitUntil: 'networkidle' });
    if (route === '/404.html') assert.equal(response.status(), 200, 'the 404 template is independently reachable for testing');
    if (route.startsWith('/tools/') && await page.locator('#sideControls').count()) assert.equal(await page.locator('#sideControls .skeleton').count(), 0, `${route}: settings skeleton should clear after boot`);
    if (route.startsWith('/tools/') && await page.locator('#progress').count()) assert.equal(await page.locator('[data-rocket-launch]').count(), 1, `${route}: shared rocket progress should be mounted`);
    if (route === '/tools/face-blur.html') assert.equal(await page.locator('#fileInput').isDisabled(), true, 'face/plate upload stays disabled until both detectors are validated');
    assert.equal(await page.locator('#langBtn').getAttribute('aria-label'), 'Change language', `${route}: language button label`);
    for (const theme of ['light', 'dark']) {
      if (theme === 'dark') await page.locator('#themeBtn').click();
      await page.mouse.move(0, 0);
      await page.waitForTimeout(220); // allow colour transition to finish
      const { violations } = await new AxeBuilder({ page }).analyze();
      assert.deepEqual(violations.map(v => ({ id: v.id, nodes: v.nodes.map(n => n.target) })), [], `${route} ${theme}: axe violations`);
      const widths = await page.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth]);
      assert.ok(widths[0] <= widths[1] + 1, `${route} ${theme}: horizontal overflow ${widths}`);
    }
    await page.locator('#themeBtn').click();
  }
  assert.deepEqual(errors, [], 'page errors');
  const missingResponse = await page.goto(base + '/this-page-does-not-exist', { waitUntil:'networkidle' });
  assert.equal(missingResponse.status(), 404);
  assert.equal(await page.locator('h1').innerText(), 'Page not found');
  assert.deepEqual((await new AxeBuilder({page}).analyze()).violations.map(v => v.id), [], 'branded 404 accessibility');
  console.log(`PASS ${routes.length} pages: real Chromium, 320px light/dark axe + overflow; branded 404`);

  await page.goto(base + '/tools/resize.html', { waitUntil:'networkidle' });
  await page.evaluate(() => window.dispatchEvent(new ErrorEvent('error', { message:'synthetic boundary probe' })));
  assert.match(await page.locator('#pageError').innerText(), /unexpected error/i);
  assert.deepEqual((await new AxeBuilder({page}).analyze()).violations.map(v => v.id), [], 'runtime error boundary accessibility');
  console.log('PASS settings skeleton completion and accessible runtime error boundary');
  await page.goto(base + '/roadmap.html', { waitUntil:'networkidle' });
  assert.equal(await page.locator('#roadmapContent .rm-item').count(), 55);
  assert.match(await page.locator('#roadmapContent .what').first().innerText(), /Per-locale English/);
  await Promise.all([page.waitForNavigation({ waitUntil:'networkidle' }), page.locator('#langBtn').click()]);
  assert.equal(await page.locator('#roadmapContent .rm-item').count(), 55);
  assert.match(await page.locator('#roadmapContent .what').first().innerText(), /ইংরেজি ও বাংলা/);
  assert.deepEqual((await new AxeBuilder({page}).analyze()).violations.map(v => v.id), [], 'Bengali data-driven roadmap accessibility');
  await Promise.all([page.waitForNavigation({ waitUntil:'networkidle' }), page.locator('#langBtn').click()]);
  console.log('PASS data-driven roadmap renders aligned EN/BN content and remains accessible');

  await page.goto(base + '/', { waitUntil:'networkidle' });
  assert.equal(await page.locator('.quick-task').count(), 5);
  assert.deepEqual(await page.locator('.quick-task').evaluateAll(links => links.map(link => new URL(link.href).pathname)), [
    '/tools/remove-bg.html', '/tools/id-photo.html', '/tools/compress.html', '/tools/convert.html', '/tools/upscale.html',
  ]);
  assert.equal(await page.locator('#quickTasksTitle').innerText(), 'What would you like to do?');
  assert.equal(await page.locator('#toolGrid .card').count(), 15);
  await page.locator('#toolCategory').selectOption('edit');
  assert.equal(await page.locator('#toolGrid .card').count(), 8, 'category filter narrows the editor group');
  assert.equal(await page.locator('#toolGrid h2').first().innerText(), 'Grayscale Converter');
  await page.locator('#toolCategory').selectOption('all');
  await Promise.all([page.waitForNavigation({ waitUntil:'networkidle' }), page.locator('#langBtn').click()]);
  assert.equal(await page.locator('#quickTasksTitle').innerText(), 'আপনি কী করতে চান?');
  assert.equal(await page.locator('#toolCategory option[value="ai"]').innerText(), 'AI ও প্রতিকৃতি');
  await page.locator('#toolCategory').selectOption('files');
  assert.equal(await page.locator('#toolGrid .card').count(), 2, 'Bengali category filter remains functional');
  await page.locator('#toolCategory').selectOption('all');
  assert.match(await page.locator('.quick-task').first().innerText(), /সম্মতিতে সার্ভার/);
  assert.deepEqual((await new AxeBuilder({page}).analyze()).violations.map(v => v.id), [], 'Bengali task shortcuts accessibility');
  await Promise.all([page.waitForNavigation({ waitUntil:'networkidle' }), page.locator('#langBtn').click()]);
  console.log('PASS task-based dashboard shortcuts, destinations, EN/BN copy and accessibility');

  await page.goto(base + '/privacy.html', { waitUntil:'networkidle' });
  assert.equal(await page.locator('h1').innerText(), 'Privacy & image processing');
  assert.match(await page.locator('#privacyLocalTitle').innerText(), /Processed in your browser/);
  assert.equal(await page.locator('footer a[href="/privacy.html"]').count(), 1);
  await Promise.all([page.waitForNavigation({ waitUntil:'networkidle' }), page.locator('#langBtn').click()]);
  assert.equal(await page.locator('h1').innerText(), 'গোপনীয়তা ও ছবি প্রক্রিয়াকরণ');
  assert.match(await page.locator('#privacyServerTitle').innerText(), /যেসব টুলে/);
  assert.deepEqual((await new AxeBuilder({page}).analyze()).violations.map(v => v.id), [], 'Bengali privacy guide accessibility');
  await Promise.all([page.waitForNavigation({ waitUntil:'networkidle' }), page.locator('#langBtn').click()]);
  console.log('PASS bilingual privacy guide, processing notice, footer discovery and accessibility');

  await page.goto(base + '/faq.html', { waitUntil:'networkidle' });
  assert.equal(await page.locator('details').count(), 8);
  assert.equal(await page.locator('h1').innerText(), 'Frequently asked questions');
  await Promise.all([page.waitForNavigation({ waitUntil:'networkidle' }), page.locator('#langBtn').click()]);
  assert.match(await page.locator('details summary').first().innerText(), /আমার ছবি/);
  assert.deepEqual((await new AxeBuilder({page}).analyze()).violations.map(v => v.id), [], 'Bengali FAQ accessibility');
  await Promise.all([page.waitForNavigation({ waitUntil:'networkidle' }), page.locator('#langBtn').click()]);

  await page.goto(base + '/about.html', { waitUntil:'networkidle' });
  assert.equal(await page.locator('h1').innerText(), 'About Tools AI');
  await Promise.all([page.waitForNavigation({ waitUntil:'networkidle' }), page.locator('#langBtn').click()]);
  assert.equal(await page.locator('h1').innerText(), 'Tools AI পরিচিতি');
  await Promise.all([page.waitForNavigation({ waitUntil:'networkidle' }), page.locator('#langBtn').click()]);

  await page.goto(base + '/api-docs.html', { waitUntil:'networkidle' });
  assert.ok(await page.locator('.api-endpoint').count() >= 13);
  assert.ok(await page.locator('.api-endpoint').filter({hasText:'/api/infer/face-blur'}).innerText().then(text => /Deprecated|validation-only/i.test(text)));
  assert.deepEqual((await new AxeBuilder({page}).analyze()).violations.map(v => v.id), [], 'API docs accessibility');
  console.log('PASS bilingual FAQ/About, OpenAPI endpoint rendering, release gates and accessibility');

  await page.goto(base + '/');
  await page.locator('#settingsBtn').click();
  const dialog = page.getByRole('dialog');
  assert.equal(await dialog.count(), 1);
  const dialogAxe = await new AxeBuilder({ page }).analyze();
  assert.deepEqual(dialogAxe.violations.map(v => v.id), [], 'global settings accessibility');
  assert.ok(await page.evaluate(() => document.querySelector('[role=dialog]').contains(document.activeElement)), 'focus enters dialog');
  for (let i = 0; i < 30; i++) {
    await page.keyboard.press('Tab');
    assert.ok(await page.evaluate(() => document.querySelector('[role=dialog]').contains(document.activeElement)), 'focus stays inside dialog');
  }
  await page.keyboard.press('Escape');
  assert.equal(await dialog.count(), 0);
  assert.equal(await page.evaluate(() => document.activeElement.id), 'settingsBtn');
  await page.locator('#langBtn').click();
  await page.waitForLoadState('networkidle');
  assert.equal(await page.locator('html').getAttribute('lang'), 'bn');
  assert.match(await page.locator('#langBtn').getAttribute('aria-label'), /ভাষা/);
  assert.deepEqual((await new AxeBuilder({ page }).analyze()).violations.map(v => v.id), []);
  await page.locator('#langBtn').click();
  await page.waitForLoadState('networkidle');
  console.log('PASS keyboard dialog focus trap, Bengali labels and return');

  await page.goto(base + '/tools/border.html');
  const png = await page.evaluate(() => {
    const canvas = document.createElement('canvas'); canvas.width = 32; canvas.height = 20;
    const ctx = canvas.getContext('2d'); ctx.fillStyle = '#ff0000'; ctx.fillRect(0,0,16,20); ctx.fillStyle = '#0000ff'; ctx.fillRect(16,0,16,20);
    return canvas.toDataURL('image/png').split(',')[1];
  });
  const file = { name: 'two-colours.png', mimeType: 'image/png', buffer: Buffer.from(png,'base64') };

  await page.goto(base + '/tools/compress.html', { waitUntil:'networkidle' });
  await page.locator('#fileInput').setInputFiles(file);
  await page.waitForSelector('#workspace:not(.hidden)');
  await page.getByLabel('Format', { exact:true }).selectOption('webp');
  assert.match(await page.locator('#formatRecText').innerText(), /already using/i);
  assert.equal(await page.locator('#formatRecApply').isHidden(), true);
  await page.getByLabel('Format', { exact:true }).selectOption('jpeg');
  assert.match(await page.locator('#formatRecText').innerText(), /WebP/);
  assert.equal(await page.locator('#formatRecApply').isVisible(), true);
  console.log('PASS compressor manual format changes refresh WebP recommendations');

  await page.goto(base + '/tools/convert.html', { waitUntil:'networkidle' });
  await page.locator('[data-rocket-launch]').waitFor({ state: 'attached' });
  assert.equal(await page.locator('[data-rocket-launch]').isHidden(),true,'rocket stays hidden while the converter is idle');
  assert.match(await page.locator('.format-guidance').innerText(), /WebP and AVIF encoding depend on browser support/);
  assert.equal(await page.locator('#formatMatrixBody tr').count(),5);
  assert.equal(await page.locator('#formatMatrixBody td').count(),25);
  assert.equal(await page.locator('#formatMatrixBody td.active').count(),16);
  assert.equal(await page.locator('td[data-input="pdf"][data-output="pdf"]').getAttribute('data-status'),'unavailable');
  await page.locator('#encoderSupport:not(.is-checking)').waitFor();
  assert.match(await page.locator('#encoderSupport').innerText(),/WebP|AVIF/);
  if (await page.locator('#encoderSupport').evaluate(el => el.classList.contains('is-warning'))) {
    assert.match(await page.locator('#encoderSupport').innerText(),/PNG or JPEG/);
  }
  const unsupportedEncoderPage = await context.newPage();
  await unsupportedEncoderPage.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.toBlob;
    HTMLCanvasElement.prototype.toBlob = function (callback, type, ...args) {
      if (type === 'image/avif') {
        callback(new Blob(['not-avif'], { type: 'image/png' }));
        return;
      }
      return original.call(this, callback, type, ...args);
    };
  });
  await unsupportedEncoderPage.goto(base + '/tools/convert.html', { waitUntil: 'networkidle' });
  await unsupportedEncoderPage.locator('#encoderSupport.is-warning').waitFor();
  assert.match(await unsupportedEncoderPage.locator('#encoderSupport').innerText(), /AVIF.*PNG or JPEG/);
  assert.match(await unsupportedEncoderPage.locator('#format option[value="avif"]').innerText(), /unavailable/);
  await unsupportedEncoderPage.close();
  await page.locator('#mode').selectOption('pdf');
  assert.equal(await page.locator('#formatMatrixBody td.active').count(),4);
  await page.locator('#mode').selectOption('raster');
  assert.equal(await page.locator('#formatMatrixBody td.active').count(),4);
  await page.locator('#mode').selectOption('image');
  assert.equal(await page.locator('#formatMatrixBody td.active').count(),16);
  await Promise.all([page.waitForNavigation({ waitUntil:'networkidle' }), page.locator('#langBtn').click()]);
  assert.match(await page.locator('.format-guidance').innerText(), /ব্রাউজার-সমর্থনের ওপর নির্ভরশীল/);
  await Promise.all([page.waitForNavigation({ waitUntil:'networkidle' }), page.locator('#langBtn').click()]);
  const conversionApis = [];
  const apiWatch = request => { if (new URL(request.url()).pathname.startsWith('/api/')) conversionApis.push(request.url()); };
  page.on('request', apiWatch);
  for (const target of ['jpeg', 'webp']) {
    await page.locator('#mode').selectOption('image');
    await page.locator('#format').selectOption(target);
    await page.locator('#fileInput').setInputFiles(file);
    await page.locator('#convertBtn').click();
    const extension = target === 'jpeg' ? 'jpg' : 'webp';
    await page.locator(`#results a[download$=".${extension}"]`).waitFor();
    const downloadPromise = page.waitForEvent('download');
    await page.locator('#results a[download]').first().click();
    const convertedDownload = await downloadPromise;
    const convertedBytes = readFileSync(await convertedDownload.path());
    const imageInfo = await page.evaluate(async encoded => {
      const bytes = Uint8Array.from(atob(encoded), ch => ch.charCodeAt(0));
      const bitmap = await createImageBitmap(new Blob([bytes]));
      const canvas = document.createElement('canvas'); canvas.width=bitmap.width; canvas.height=bitmap.height;
      const ctx=canvas.getContext('2d'); ctx.drawImage(bitmap,0,0); const pixel=ctx.getImageData(4,4,1,1).data;
      bitmap.close(); return {width:canvas.width,height:canvas.height,pixel:Array.from(pixel)};
    }, convertedBytes.toString('base64'));
    assert.deepEqual([imageInfo.width,imageInfo.height],[32,20]);
    assert.ok(imageInfo.pixel[0] > imageInfo.pixel[1], `${target}: red source pixel survives conversion`);
  }
  const avifSupported = await page.evaluate(async () => {
    const canvas=document.createElement('canvas');canvas.width=2;canvas.height=2;
    const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/avif',0.8));
    return blob?.type==='image/avif';
  });
  await page.locator('#mode').selectOption('image');
  await page.locator('#format').selectOption('avif');
  await page.locator('#fileInput').setInputFiles(file);
  await page.locator('#convertBtn').click();
  if (avifSupported) await page.locator('#results a[download$=".avif"]').waitFor();
  else await page.getByText(/cannot encode AVIF/i).waitFor();

  await page.locator('#mode').selectOption('pdf');
  await page.locator('#fileInput').setInputFiles([file, {...file,name:'second-colors.png'}]);
  await page.evaluate(() => {
    const original = HTMLCanvasElement.prototype.toBlob;
    window.__pdfOriginalToBlob = original;
    let delayed = false;
    HTMLCanvasElement.prototype.toBlob = function (callback, type, ...args) {
      if (type === 'image/jpeg' && !delayed) {
        delayed = true;
        return original.call(this, blob => {
          window.__releasePdfEncode = () => callback(blob);
          document.body.dataset.pdfEncodeReady = 'true';
        }, type, ...args);
      }
      return original.call(this, callback, type, ...args);
    };
  });
  await page.locator('#convertBtn').click();
  await page.locator('[data-rocket-launch]:not(.hidden)').waitFor();
  await page.locator('body[data-pdf-encode-ready="true"]').waitFor();
  assert.equal(await page.locator('[data-rocket-launch]').getAttribute('data-state'),'running','rocket launches while the first PDF page is being encoded');
  assert.equal(await page.locator('[data-rocket-launch]').evaluate(el => el.style.getPropertyValue('--rocket-progress')),'0%','rocket starts at the bottom before PDF encoding finishes');
  const launchGeometry=await page.evaluate(()=>{const panel=document.querySelector('[data-rocket-launch]').getBoundingClientRect();const rocket=document.querySelector('.rocket-launch__rocket').getBoundingClientRect();return {panelTop:panel.top,panelBottom:panel.bottom,rocketTop:rocket.top,rocketBottom:rocket.bottom};});
  assert.ok(launchGeometry.rocketTop>=launchGeometry.panelTop-1&&launchGeometry.rocketBottom<=launchGeometry.panelBottom+1,'rocket is visible on the launchpad at 0%');
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1),'rocket launch does not overflow mobile layout');
  await page.evaluate(() => {
    window.__releasePdfEncode();
    HTMLCanvasElement.prototype.toBlob = window.__pdfOriginalToBlob;
    delete document.body.dataset.pdfEncodeReady;
  });
  await page.locator('#results a[download$=".pdf"]').waitFor();
  assert.equal(await page.locator('[data-rocket-launch]').getAttribute('data-state'),'complete','rocket reaches the top when the PDF is ready');
  assert.equal(await page.locator('[data-rocket-launch]').evaluate(el => el.style.getPropertyValue('--rocket-progress')),'100%','rocket completion matches real PDF progress');
  const completeGeometry=await page.evaluate(()=>{const panel=document.querySelector('[data-rocket-launch]').getBoundingClientRect();const rocket=document.querySelector('.rocket-launch__rocket').getBoundingClientRect();return {panelTop:panel.top,panelBottom:panel.bottom,rocketTop:rocket.top,rocketBottom:rocket.bottom};});
  assert.ok(completeGeometry.rocketTop>=completeGeometry.panelTop-1&&completeGeometry.rocketBottom<=completeGeometry.panelBottom+1,'rocket is fully visible at the top when the PDF is ready');
  const pdfDownloadPromise=page.waitForEvent('download');
  await page.locator('#results a[download]').click();
  const pdfDownload=await pdfDownloadPromise;
  const pdfBytes=readFileSync(await pdfDownload.path());
  assert.equal(pdfBytes.subarray(0,8).toString(),'%PDF-1.4');
  await page.locator('#mode').selectOption('raster');
  await page.locator('#format').selectOption('png');
  await page.locator('#fileInput').setInputFiles({name:'converted.pdf',mimeType:'application/pdf',buffer:pdfBytes});
  await page.locator('#convertBtn').click();
  await page.locator('#results .convert-result').nth(1).waitFor();
  assert.equal(await page.locator('#results a[download$=".png"]').count(),2);
  const pdfPageDownloadPromise=page.waitForEvent('download');
  await page.locator('#results a[download$=".png"]').first().click();
  const pageDownload=await pdfPageDownloadPromise;
  const rasterBytes=readFileSync(await pageDownload.path());
  assert.deepEqual(Array.from(rasterBytes.subarray(0,8)),[137,80,78,71,13,10,26,10]);
  const rasterInfo=await page.evaluate(async encoded=>{const bytes=Uint8Array.from(atob(encoded),ch=>ch.charCodeAt(0));const bmp=await createImageBitmap(new Blob([bytes]));const c=document.createElement('canvas');c.width=bmp.width;c.height=bmp.height;const x=c.getContext('2d');x.drawImage(bmp,0,0);const p=x.getImageData(8,8,1,1).data;bmp.close();return {w:c.width,h:c.height,p:Array.from(p)}},rasterBytes.toString('base64'));
  assert.deepEqual([rasterInfo.w,rasterInfo.h],[32,20],'default PDF raster keeps the original pixel dimensions');
  assert.ok(rasterInfo.p[0]>rasterInfo.p[1],'PDF raster preserves the red pixel');
  assert.equal(await page.locator('#pdfScale').inputValue(),'1','PDF raster defaults to original-size output');

  // The optional high-quality mode remains available without changing the default.
  await page.locator('#pdfScale').selectOption('2');
  await page.locator('#convertBtn').click();
  await page.locator('#results .convert-result').nth(1).waitFor();
  const highResDownloadPromise=page.waitForEvent('download');
  await page.locator('#results a[download$=".png"]').first().click();
  const highResDownload=await highResDownloadPromise;
  const highResBytes=readFileSync(await highResDownload.path());
  const highResInfo=await page.evaluate(async encoded=>{const bytes=Uint8Array.from(atob(encoded),ch=>ch.charCodeAt(0));const bmp=await createImageBitmap(new Blob([bytes]));const info={w:bmp.width,h:bmp.height};bmp.close();return info;},highResBytes.toString('base64'));
  assert.deepEqual([highResInfo.w,highResInfo.h],[64,40],'optional 2× PDF raster retains higher-resolution output');
  const zipDownloadPromise=page.waitForEvent('download');
  await page.locator('#resultStatus button').click();
  const zipDownload=await zipDownloadPromise;
  assert.deepEqual(Array.from(readFileSync(await zipDownload.path()).subarray(0,4)),[80,75,3,4]);
  await page.locator('#pdfScale').selectOption('1');

  // PDF page picker: thumbnails load locally and a range converts only that page.
  await page.locator('#fileInput').setInputFiles({name:'converted.pdf',mimeType:'application/pdf',buffer:pdfBytes});
  const pageRange = page.locator('.pdf-file-panel input[type="text"]');
  await pageRange.waitFor();
  await page.locator('.pdf-file-panel input[type="text"]:not([disabled])').waitFor();
  await page.locator('.pdf-page-thumb canvas').nth(1).waitFor();
  assert.equal(await page.locator('.pdf-page-card').count(),2);
  await pageRange.fill('2');
  await pageRange.press('Tab');
  assert.equal(await page.locator('#convertBtn').isDisabled(),false);
  await page.locator('#convertBtn').click();
  await page.locator('#results .convert-result').waitFor();
  assert.equal(await page.locator('#results .convert-result').count(),1);
  assert.match(await page.locator('#results a[download]').getAttribute('download'),/page 2\.png$/);
  page.off('request',apiWatch);
  assert.deepEqual(conversionApis,[],'image and PDF conversion must not upload files or call APIs');
  assert.deepEqual((await new AxeBuilder({page}).analyze()).violations.map(v=>v.id),[],'converted-image results accessibility');
  console.log('PASS client-only PNG/JPEG/WebP/AVIF conversion, multipage PDF round-trip, page selection, ZIP and bounded outputs');
  await page.goto(base + '/tools/border.html');
  const slider = async (label, value) => page.getByRole('slider', { name: label }).evaluate((el, n) => { el.value = n; el.dispatchEvent(new Event('input', { bubbles: true })); }, String(value));
  await slider(/Border width/, 4);
  await page.getByText('Rounded corners', { exact: true }).click();
  await slider(/Corner radius/, 10);
  await page.getByText('Inner border', { exact: true }).click();
  await slider(/Inner border width/, 2);
  await page.locator('#fileInput').setInputFiles(file);
  await page.waitForSelector('#downloadBtn:not(.hidden)');
  const pixels = await page.evaluate(async () => {
    const img = document.querySelector('#resultImg'); await img.decode();
    const c = document.createElement('canvas'); c.width = img.naturalWidth; c.height = img.naturalHeight;
    const ctx = c.getContext('2d'); ctx.drawImage(img,0,0);
    const p = (x,y) => Array.from(ctx.getImageData(x,y,1,1).data);
    return { width: c.width, height: c.height, corner: p(0,0), outer: p(22,1), inner: p(4,16), left: p(8,16), right: p(35,16) };
  });
  assert.equal(pixels.width,44); assert.equal(pixels.height,32);
  assert.equal(pixels.corner[3],0); assert.deepEqual(pixels.outer,[255,255,255,255]);
  assert.deepEqual(pixels.inner,[0,0,0,255]); assert.deepEqual(pixels.left,[255,0,0,255]); assert.deepEqual(pixels.right,[0,0,255,255]);
  let prematureDownload = false;
  const onPrematureDownload = () => { prematureDownload = true; };
  page.on('download', onPrematureDownload);
  await page.evaluate(() => {
    const label = [...document.querySelectorAll('#sideControls label')].find(el => el.textContent === 'Format');
    const select = document.getElementById(label.htmlFor);
    select.value = 'jpeg'; select.dispatchEvent(new Event('change', {bubbles:true}));
    document.querySelector('#downloadBtn').click(); // even a keyboard/programmatic click cannot save the stale PNG
  });
  assert.equal(await page.locator('#downloadBtn').isHidden(), true);
  await page.waitForTimeout(150);
  assert.equal(prematureDownload, false, 'old PNG must not download with a JPEG extension');
  page.off('download', onPrematureDownload);
  await page.waitForSelector('#downloadBtn:not(.hidden)');
  const jpegDownload = page.waitForEvent('download');
  await page.locator('#downloadBtn').click();
  const jpeg = await jpegDownload;
  assert.match(jpeg.suggestedFilename(), /\.jpg$/);
  assert.equal(readFileSync(await jpeg.path()).readUInt16BE(0), 0xffd8);
  await page.getByLabel('Format', {exact:true}).selectOption('png');
  await page.waitForSelector('#downloadBtn:not(.hidden)');
  await page.locator('#fileInput').setInputFiles([file, {name:'broken.png',mimeType:'image/png',buffer:Buffer.from('not an image')}]);
  await page.waitForSelector('#batchPanel:not(.hidden)');
  assert.equal(await page.locator('#dropzone').isVisible(), true, 'batch can be replaced');
  assert.match(await page.locator('#batchGrid').innerText(), /error/i);
  await page.locator('#batchRunBtn').click();
  await page.waitForSelector('#batchGrid .batch-item.done a[download]');
  const batchPixels = await page.evaluate(async () => {
    const link = document.querySelector('#batchGrid .batch-item.done a[download]');
    const bitmap = await createImageBitmap(await (await fetch(link.href)).blob());
    const c = document.createElement('canvas'); c.width = bitmap.width; c.height = bitmap.height;
    const ctx = c.getContext('2d'); ctx.drawImage(bitmap,0,0); return { width:c.width, height:c.height, left:Array.from(ctx.getImageData(8,16,1,1).data) };
  });
  assert.equal(batchPixels.width,44); assert.equal(batchPixels.height,32); assert.deepEqual(batchPixels.left,[255,0,0,255]);
  const downloadPromise = page.waitForEvent('download');
  await page.locator('#batchZipBtn').click();
  const download = await downloadPromise;
  const zip = readFileSync(await download.path());
  assert.equal(zip.readUInt32LE(0), 0x04034b50, 'ZIP local header');
  assert.ok(zip.includes(Buffer.from('01-two-colours-bordered.png')), 'ZIP contains the successful image');
  assert.ok(zip.includes(Buffer.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a])), 'ZIP contains PNG data');
  // Delay the first encoder to prove settings cannot change halfway through a batch.
  await page.locator('#fileInput').setInputFiles([file, {...file, name:'second.png'}]);
  await page.waitForSelector('#batchPanel:not(.hidden)');
  await page.evaluate(() => {
    const original = HTMLCanvasElement.prototype.toBlob;
    window.__originalToBlob = original;
    window.__firstEncode = new Promise(resolve => { window.__encodeStarted = resolve; });
    let delayed = false;
    HTMLCanvasElement.prototype.toBlob = function (callback, ...args) {
      return original.call(this, blob => {
        if (!delayed) { delayed = true; window.__releaseEncode = () => callback(blob); window.__encodeStarted(); }
        else callback(blob);
      }, ...args);
    };
  });
  await page.locator('#batchRunBtn').click();
  await page.evaluate(() => window.__firstEncode);
  assert.equal(await page.locator('[data-rocket-launch]').getAttribute('data-state'),'running','batch rocket launches during the delayed item');
  assert.equal(await page.getByLabel('Format', {exact:true}).isDisabled(), true);
  assert.equal(await page.locator('#resetBtn').isDisabled(), true);
  assert.equal(await page.locator('#batchRunBtn').isDisabled(), true);
  assert.equal(await page.locator('#batchZipBtn').isDisabled(), true);
  assert.equal(await page.locator('#batchGrid a[download]').count(), 0);
  await page.waitForTimeout(250);
  assert.deepEqual((await new AxeBuilder({page}).analyze()).violations.map(v => ({id:v.id,nodes:v.nodes.map(n=>n.target)})), [], 'running batch accessibility');
  await page.evaluate(() => window.__releaseEncode());
  await page.locator('#batchGrid .batch-item.done a[download]').nth(1).waitFor();
  assert.equal(await page.locator('[data-rocket-launch]').getAttribute('data-state'),'complete','batch rocket reaches the top after all items succeed');
  assert.equal(await page.locator('[data-rocket-launch]').evaluate(el => el.style.getPropertyValue('--rocket-progress')),'100%','batch rocket completion matches overall item progress');
  assert.deepEqual(await page.locator('#batchGrid a[download]').evaluateAll(links => links.map(link => link.download)), ['two-colours-bordered.png','second-bordered.png']);
  assert.deepEqual((await new AxeBuilder({page}).analyze()).violations.map(v => v.id), [], 'completed batch accessibility');
  await page.getByLabel('Format', {exact:true}).selectOption('jpeg');
  assert.equal(await page.locator('#batchGrid a[download]').count(), 0, 'changed settings invalidate old results');
  assert.equal(await page.locator('#batchZipBtn').isHidden(), true);
  assert.match(await page.locator('#batchProgress').innerText(), /Run the batch again/);
  await page.getByLabel('Format', {exact:true}).selectOption('png');
  await page.evaluate(() => { HTMLCanvasElement.prototype.toBlob = window.__originalToBlob; });
  await page.locator('#fileInput').setInputFiles(file);
  await page.waitForSelector('#workspace:not(.hidden)');
  assert.equal(await page.locator('#batchPanel').isHidden(), true);
  console.log('PASS real PNG pixels, border corners/inner frame, mixed batch and replacement');

  // Check several other editors with real decoded canvas pixels, not a canvas mock.
  const resultPixels = async () => page.evaluate(async () => {
    const img = document.querySelector('#resultImg'); await img.decode();
    const c = document.createElement('canvas'); c.width = img.naturalWidth; c.height = img.naturalHeight;
    const ctx = c.getContext('2d'); ctx.drawImage(img,0,0);
    const pixel = (x,y) => Array.from(ctx.getImageData(x,y,1,1).data);
    return { width:c.width, height:c.height, tl:pixel(2,2), bl:pixel(2,c.height-3), left:pixel(2,Math.floor(c.height/2)), right:pixel(c.width-3,Math.floor(c.height/2)) };
  });
  const openEditor = async name => {
    await page.goto(base + `/tools/${name}.html`, { waitUntil:'networkidle' });
    await page.locator('#fileInput').setInputFiles(file);
    await page.waitForSelector('#downloadBtn:not(.hidden)');
  };
  await openEditor('rotate');
  await page.getByLabel('Rotate angle').selectOption('90'); await page.waitForTimeout(600);
  let out = await resultPixels();
  assert.deepEqual([out.width,out.height], [20,32]);
  assert.deepEqual(out.tl,[255,0,0,255]); assert.deepEqual(out.bl,[0,0,255,255]);
  await openEditor('resize'); out = await resultPixels(); assert.deepEqual([out.width,out.height],[16,10]);
  await page.getByLabel('Resampling quality').selectOption('medium'); await page.waitForTimeout(650);
  assert.equal(await page.getByLabel('Resampling quality').inputValue(), 'medium');
  await page.locator('#undoBtn').click(); await page.waitForTimeout(650);
  assert.equal(await page.getByLabel('Resampling quality').inputValue(), 'high', 'undo restores the resize resampling setting');
  await page.locator('#redoBtn').click(); await page.waitForTimeout(650);
  assert.equal(await page.getByLabel('Resampling quality').inputValue(), 'medium', 'redo reapplies the resize resampling setting');
  await slider(/^Percent/,75); await page.waitForTimeout(650); out = await resultPixels();
  assert.deepEqual([out.width,out.height],[24,15], 'resize control change is captured in history');
  await page.locator('#undoBtn').click(); await page.waitForTimeout(650); out = await resultPixels();
  assert.deepEqual([out.width,out.height],[16,10], 'shared undo restores resize parameters');
  await page.locator('#redoBtn').click(); await page.waitForTimeout(650); out = await resultPixels();
  assert.deepEqual([out.width,out.height],[24,15], 'shared redo reapplies resize parameters');
  await openEditor('crop');
  await page.locator('#cropEditorImg').scrollIntoViewIfNeeded();
  const cropBox = await page.locator('#cropEditorImg').boundingBox();
  await page.mouse.move(cropBox.x + cropBox.width * 0.25, cropBox.y + cropBox.height * 0.2);
  await page.mouse.down();
  await page.mouse.move(cropBox.x + cropBox.width * 0.75, cropBox.y + cropBox.height * 0.8, { steps: 5 });
  await page.mouse.up();
  await page.waitForTimeout(600); out = await resultPixels();
  assert.deepEqual([out.width,out.height],[16,12], 'drag creates a pixel-accurate crop rectangle');
  assert.equal(await page.locator('#undoBtn').isDisabled(),false);
  await page.locator('#undoBtn').click(); await page.waitForTimeout(600); out = await resultPixels();
  assert.deepEqual([out.width,out.height],[32,20], 'undo restores the original crop bounds');
  await page.locator('#redoBtn').click(); await page.waitForTimeout(600); out = await resultPixels();
  assert.deepEqual([out.width,out.height],[16,12], 'redo reapplies the drag crop');
  const touchContext = await browser.newContext({ viewport:{width:320,height:844}, hasTouch:true, isMobile:true });
  const touchPage = await touchContext.newPage();
  await touchPage.goto(base + '/tools/crop.html', { waitUntil:'networkidle' });
  await touchPage.locator('#fileInput').setInputFiles(file);
  await touchPage.waitForSelector('#workspace:not(.hidden)');
  await touchPage.locator('#cropEditorImg').scrollIntoViewIfNeeded();
  const touchEditor = await touchPage.locator('#cropEditorImg').boundingBox();
  const cropBoundsBeforeTouch = await touchPage.locator('#sideControls input[type="range"]').evaluateAll(inputs => inputs.slice(0,4).map(input => input.value));
  const touchSession = await touchContext.newCDPSession(touchPage);
  await touchSession.send('Input.dispatchTouchEvent', { type:'touchStart', touchPoints:[{ id:1, x:touchEditor.x+touchEditor.width*0.5, y:touchEditor.y+touchEditor.height*0.5 }] });
  await touchSession.send('Input.dispatchTouchEvent', { type:'touchMove', touchPoints:[{ id:1, x:touchEditor.x+touchEditor.width*0.75, y:touchEditor.y+touchEditor.height*0.75 }] });
  await touchSession.send('Input.dispatchTouchEvent', { type:'touchEnd', touchPoints:[] });
  await touchSession.detach();
  await touchPage.waitForTimeout(550);
  const cropBoundsAfterTouch = await touchPage.locator('#sideControls input[type="range"]').evaluateAll(inputs => inputs.slice(0,4).map(input => input.value));
  assert.notDeepEqual(cropBoundsAfterTouch, cropBoundsBeforeTouch, 'emulated mobile touch-pointer drag changes crop bounds');
  await touchContext.close();
  const cropLeft = page.locator('#sideControls input[type="range"]').first();
  const leftBeforeArrow = Number(await cropLeft.inputValue());
  await page.locator('#cropEditor').focus();
  await page.keyboard.press('ArrowRight'); await page.waitForTimeout(500);
  assert.equal(Number(await cropLeft.inputValue()),leftBeforeArrow+1,'arrow key nudges crop selection');
  await page.keyboard.press('Control+z'); await page.waitForTimeout(500);
  assert.equal(Number(await cropLeft.inputValue()),leftBeforeArrow,'Ctrl+Z restores the prior selection');
  await slider(/^Left/, 50); await slider(/^Right/, 100); await page.waitForTimeout(600); out = await resultPixels();
  assert.deepEqual([out.width,out.height],[16,12]); assert.deepEqual(out.left,[0,0,255,255]);
  await page.getByRole('button', {name:'1:1', exact:true}).click();
  await page.waitForSelector('#downloadBtn:not(.hidden)'); out = await resultPixels();
  assert.deepEqual([out.width,out.height],[20,20], 'square preset center-crops a single image');
  assert.equal(await page.getByRole('button', {name:'1:1', exact:true}).getAttribute('aria-pressed'),'true');
  const portrait = await page.evaluate(() => { const c=document.createElement('canvas'); c.width=10; c.height=30; c.getContext('2d').fillRect(0,0,10,30); return c.toDataURL().split(',')[1]; });
  await page.locator('#fileInput').setInputFiles([file,{name:'portrait.png',mimeType:'image/png',buffer:Buffer.from(portrait,'base64')}]);
  await page.waitForSelector('#batchPanel:not(.hidden)');
  await page.getByRole('button', {name:'1:1', exact:true}).click();
  assert.match(await page.locator('#batchProgress').innerText(), /1:1/);
  await page.locator('#batchRunBtn').click();
  await page.locator('#batchGrid .batch-item.done a[download]').nth(1).waitFor();
  const cropSizes = await page.evaluate(async () => Promise.all([...document.querySelectorAll('#batchGrid a[download]')].map(async link => {
    const bitmap = await createImageBitmap(await (await fetch(link.href)).blob()); return [bitmap.width, bitmap.height];
  })));
  assert.deepEqual(cropSizes, [[20,20],[10,10]], 'preset independently center-crops different batch aspect ratios');
  await slider(/^Left/, 10);
  assert.equal(await page.getByRole('button', {name:'1:1', exact:true}).getAttribute('aria-pressed'),'false');
  assert.equal(await page.locator('#batchZipBtn').isHidden(), true);
  await openEditor('grayscale'); out = await resultPixels();
  assert.equal(out.left[0],out.left[1]); assert.equal(out.left[1],out.left[2]);
  assert.equal(out.right[0],out.right[1]); assert.equal(out.right[1],out.right[2]);
  await openEditor('adjust'); out = await resultPixels(); assert.deepEqual(out.left,[255,0,0,255]); assert.deepEqual(out.right,[0,0,255,255]);
  await openEditor('filter'); out = await resultPixels(); assert.notDeepEqual(out.left,[255,0,0,255]);
  await openEditor('compress');
  const encodedType = await page.evaluate(async () => (await fetch(document.querySelector('#resultImg').src)).blob().then(b => b.type));
  assert.equal(encodedType,'image/jpeg');
  const noisyPng = await page.evaluate(() => {
    const c = document.createElement('canvas'); c.width = 512; c.height = 512;
    const ctx = c.getContext('2d'); const image = ctx.createImageData(c.width, c.height); let seed = 17;
    for (let i = 0; i < image.data.length; i += 4) { seed = (seed * 16807) % 2147483647; image.data[i] = seed & 255; image.data[i+1] = (seed >>> 8) & 255; image.data[i+2] = (seed >>> 16) & 255; image.data[i+3] = 255; }
    ctx.putImageData(image,0,0); return c.toDataURL('image/png').split(',')[1];
  });
  await page.locator('#fileInput').setInputFiles({ name:'noisy-large.png', mimeType:'image/png', buffer:Buffer.from(noisyPng,'base64') });
  await page.getByLabel('Try to fit a maximum file size').selectOption('100');
  let targetStatus = '';
  for (let attempt = 0; attempt < 300; attempt++) {
    targetStatus = await page.locator('#statusLine').innerText();
    if (/Size target met|Could not reach/.test(targetStatus)) break;
    await page.waitForTimeout(100);
  }
  const targetCheck = await page.evaluate(async () => ({ size:(await (await fetch(document.querySelector('#resultImg').src)).blob()).size, status:document.querySelector('#statusLine').textContent }));
  assert.ok(targetCheck.size <= 100 * 1024, `target-size encoder should meet the test fixture budget: ${targetCheck.size} bytes (${targetCheck.status})`);
  assert.match(targetCheck.status,/Size target met/);
  console.log('PASS real rotate/resize/crop/filter pixels, resize quality history and compressor target-size encoding');

  for (const name of ['compress','grayscale','rotate','resize','crop','adjust','filter','text-overlay','border','metadata']) {
    await page.goto(base + `/tools/${name}.html`, {waitUntil:'networkidle'});
    await page.locator('#fileInput').setInputFiles(file);
    await page.waitForSelector('#workspace:not(.hidden)');
    await page.waitForTimeout(250); // allow theme/toast transitions to settle
    assert.deepEqual((await new AxeBuilder({page}).analyze()).violations.map(v => ({id:v.id, nodes:v.nodes.map(n=>n.target)})), [], `${name} single active-state accessibility`);
    let [scrollWidth, innerWidth] = await page.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth]);
    assert.ok(scrollWidth <= innerWidth + 1, `${name} active-state overflow`);
    await page.locator('#fileInput').setInputFiles([file,{...file,name:'second.png'}]);
    await page.waitForSelector('#batchPanel:not(.hidden)');
    await page.waitForTimeout(250);
    assert.deepEqual((await new AxeBuilder({page}).analyze()).violations.map(v => ({id:v.id, nodes:v.nodes.map(n=>n.target)})), [], `${name} batch active-state accessibility`);
    [scrollWidth, innerWidth] = await page.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth]);
    assert.ok(scrollWidth <= innerWidth + 1, `${name} batch overflow`);
  }
  await page.goto(base + '/tools/border.html', {waitUntil:'networkidle'});
  await Promise.all([page.waitForNavigation({ waitUntil:'networkidle' }), page.locator('#langBtn').click()]);
  await page.locator('#fileInput').setInputFiles([file,{...file,name:'second.png'}]);
  await page.waitForSelector('#batchPanel:not(.hidden)');
  assert.match(await page.locator('#batchGrid').innerText(), /অপেক্ষায়/);
  assert.match(await page.locator('#batchGrid button').first().getAttribute('aria-label'), /সরান/);
  await page.waitForTimeout(250);
  assert.deepEqual((await new AxeBuilder({page}).analyze()).violations.map(v => v.id), [], 'Bengali active batch accessibility');
  await Promise.all([page.waitForNavigation({ waitUntil:'networkidle' }), page.locator('#langBtn').click()]);
  console.log('PASS 10 editor/metadata upload and batch states: axe + 320px overflow; Bengali batch labels');

  // Once the service worker has installed and claimed the page, the cached shell and registry should boot offline.
  await page.goto(base + '/tools/border.html', { waitUntil: 'networkidle' });
  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  await page.reload({ waitUntil: 'networkidle' });
  assert.ok(await page.evaluate(() => !!navigator.serviceWorker.controller), 'service worker controls page');
  await context.setOffline(true);
  await page.reload({ waitUntil: 'load' });
  await page.waitForSelector('#sideControls input');
  await page.locator('#fileInput').setInputFiles(file);
  await page.waitForSelector('#downloadBtn:not(.hidden)');
  await context.setOffline(false);
  console.log('PASS cached tool boot and real image processing offline');

  // Verify browser-local ONNX model integrity and offline runtime assets. Full ONNX inference
  // is covered by the server smoke test; avoiding a second 44 MB WebAssembly session here keeps
  // Chromium's shared CI runner within memory limits after the editor pixel workflows above.
  const modelContext = await browser.newContext({ viewport: { width: 320, height: 844 } });
  const modelPage = await modelContext.newPage();
  modelPage.on('pageerror', error => errors.push(error.message));
  await modelPage.goto(base + '/tools/remove-bg.html', { waitUntil: 'networkidle' });
  await modelPage.evaluate(async () => { await navigator.serviceWorker.ready; });
  await modelPage.reload({ waitUntil: 'networkidle' });
  assert.ok(await modelPage.evaluate(() => !!navigator.serviceWorker.controller), 'model test page is service-worker controlled');
  assert.equal(await modelPage.evaluate(() => crossOriginIsolated), true, 'local WASM requires isolation');
  await modelPage.getByLabel('Run on').selectOption('local');
  await modelPage.getByLabel('WASM threads (local)').selectOption('1');
  const modelSize = await modelPage.evaluate(async () => (await (await import('/js/store.js')).fetchModelBytes()).byteLength);
  assert.equal(modelSize, 44342436, 'browser verifies the ONNX model bytes');
  const runtimeLoaded = await modelPage.evaluate(async () => {
    const ort = await import('/vendor/ort.wasm.bundle.min.mjs');
    const wasm = await fetch('/v1/ort-wasm-simd-threaded.wasm');
    const glue = await fetch('/v1/ort-wasm-simd-threaded.mjs');
    return { sessionApi: typeof ort.InferenceSession?.create === 'function', wasmOk: wasm.ok, glueOk: glue.ok };
  });
  assert.deepEqual(runtimeLoaded, { sessionApi: true, wasmOk: true, glueOk: true }, 'browser ONNX runtime and assets load');
  await modelPage.evaluate(async () => { const cache = await caches.open('toolsai-model-v1'); await cache.put('/v1/isnet-small.onnx', new Response('corrupt')); });
  await modelContext.setOffline(true);
  const rejected = await modelPage.evaluate(async () => { try { await (await import('/js/store.js')).fetchModelBytes(); return false; } catch { return true; } });
  assert.equal(rejected, true, 'corrupt cache cannot be used offline');
  await modelContext.setOffline(false);
  await modelPage.waitForTimeout(250); // allow Chromium's network emulation to return online
  const recoveredSize = await modelPage.evaluate(async () => (await (await import('/js/store.js')).fetchModelBytes()).byteLength);
  assert.equal(recoveredSize, 44342436, 'corrupt cache is recovered from verified download');
  await modelContext.setOffline(true);
  const offlineAssets = await modelPage.evaluate(async () => {
    const store = await import('/js/store.js');
    const modelBytes = await store.fetchModelBytes();
    const runtime = await caches.open('toolsai-runtime-v1');
    const wasm = await runtime.match('/v1/ort-wasm-simd-threaded.wasm');
    const glue = await runtime.match('/v1/ort-wasm-simd-threaded.mjs');
    return { modelSize: modelBytes.byteLength, wasmCached: !!wasm?.ok, glueCached: !!glue?.ok };
  });
  assert.deepEqual(offlineAssets, { modelSize: 44342436, wasmCached: true, glueCached: true }, 'verified model and runtime remain available offline');
  await modelContext.close();
  console.log('PASS browser ONNX runtime loads and verified model/runtime caches survive offline mode');

  // Matting is server-only: local mode must not silently claim it was applied.
  await page.goto(base + '/tools/remove-bg.html', { waitUntil: 'networkidle' });
  await page.getByLabel('Run on').selectOption('local');
  await page.locator('#fileInput').setInputFiles(file);
  await page.waitForSelector('#workspace:not(.hidden)');
  await page.getByLabel('Alpha matting (hair)').locator('xpath=..').click();
  let bgUploads = 0;
  page.on('request', req => { if (req.url().includes('/api/infer/remove-bg?')) bgUploads++; });
  await page.locator('#runBtn').click();
  assert.match(await page.locator('#toasts').innerText(), /only in Server mode/);
  assert.equal(bgUploads, 0);
  await page.getByLabel('Run on').selectOption('server');
  let arrived, release;
  const started = new Promise(resolve => { arrived = resolve; });
  const gate = new Promise(resolve => { release = resolve; });
  const bgHandler = async route => { arrived(); await gate; await route.continue(); };
  await page.route('**/api/infer/remove-bg?*', bgHandler);
  page.once('dialog', dialog => dialog.accept());
  await page.locator('#runBtn').click(); await started;
  assert.equal(await page.getByLabel('Run on').isDisabled(), true);
  await page.locator('#fileInput').setInputFiles({name:'replacement.png',mimeType:'image/png',buffer:Buffer.from(png,'base64')});
  assert.match(await page.locator('#toasts').innerText(), /current operation/);
  release(); await page.waitForSelector('#downloadBtn:not(.hidden)', {timeout:60000});
  await page.unroute('**/api/infer/remove-bg?*', bgHandler);
  assert.equal(bgUploads,1);
  assert.deepEqual((await new AxeBuilder({page}).analyze()).violations.map(v => v.id), [], 'active background-remover accessibility');
  await slider(/Foreground threshold/, 0.7);
  assert.equal(await page.locator('#downloadBtn').isHidden(), true, 'changed server mask settings invalidate stale downloads');
  assert.match(await page.locator('#statusLine').innerText(), /again/);
  console.log('PASS server-only matting, consent, in-flight controls and stale-result invalidation');

  // Background Remover's separate batch implementation must release full-size inputs
  // after thumbnails, inference, and settings re-render.
  await page.evaluate(() => {
    const original = window.createImageBitmap;
    window.__batchBitmapStats = { active:0, max:0, created:0, closed:0 };
    window.createImageBitmap = async (...args) => {
      const bitmap = await original(...args);
      if (!(args[0] instanceof File)) return bitmap;
      const stats = window.__batchBitmapStats;
      stats.created++; stats.active++; stats.max = Math.max(stats.max, stats.active);
      const close = bitmap.close.bind(bitmap); let closed = false;
      bitmap.close = () => { if (!closed) { closed = true; stats.active--; stats.closed++; } close(); };
      return bitmap;
    };
  });
  await page.locator('#fileInput').setInputFiles([file, {...file,name:'second.png'}]);
  await page.waitForSelector('#batchPanel:not(.hidden)');
  assert.deepEqual(await page.evaluate(() => window.__batchBitmapStats), {active:0,max:1,created:2,closed:2});
  await page.locator('#batchRunBtn').click();
  await page.waitForSelector('#zipBtn:not(.hidden)', {timeout:120000});
  assert.equal(await page.locator('#batchGrid a[download]:not(.hidden)').count(),2);
  await page.getByLabel('Export format').selectOption('jpeg');
  await page.locator('#batchRunBtn:enabled').waitFor({timeout:60000});
  assert.equal(await page.locator('#batchGrid a[download$=".jpg"]:not(.hidden)').count(),2);
  const signatures = await page.evaluate(async () => Promise.all(Array.from(document.querySelectorAll('#batchGrid a[download]'), async a => Array.from(new Uint8Array(await (await fetch(a.href)).arrayBuffer()).slice(0,2)))));
  assert.deepEqual(signatures,[[255,216],[255,216]]);
  assert.deepEqual(await page.evaluate(() => window.__batchBitmapStats), {active:0,max:1,created:6,closed:6});
  console.log('PASS real background-remover batch inference and re-render, one retained source bitmap');

  await page.goto(base + '/tools/upscale.html', { waitUntil:'networkidle' });
  await page.evaluate(() => sessionStorage.removeItem('toolsai.server-upload-consent.v1'));
  await page.locator('#fileInput').setInputFiles(file);
  let uploads = 0;
  page.on('request', req => { if (req.url().includes('/api/infer/upscale')) uploads++; });
  page.once('dialog', dialog => dialog.dismiss());
  await page.locator('#runBtn').click();
  assert.match(await page.locator('#statusLine').innerText(), /cancelled/i);
  assert.equal(uploads,0, 'declining server consent must not send the image');
  page.once('dialog', dialog => dialog.accept());
  await page.locator('#runBtn').click();
  await page.waitForSelector('#downloadBtn:not(.hidden)', { timeout:60000 });
  assert.equal(uploads,1);
  const upscaled = await resultPixels();
  assert.deepEqual([upscaled.width, upscaled.height],[128,80]);
  assert.match(await page.locator('#outputDimensions').innerText(), /128×80/);
  assert.deepEqual((await new AxeBuilder({ page }).analyze()).violations.map(v => v.id), [], 'active upscale accessibility');

  await page.locator('#setting-scale').selectOption('2');
  assert.match(await page.locator('#outputDimensions').innerText(), /64×40/);
  await page.locator('#runBtn').click();
  await page.waitForSelector('#downloadBtn:not(.hidden)', { timeout:60000 });
  assert.deepEqual([(await resultPixels()).width,(await resultPixels()).height],[64,40]);
  await page.locator('#regionToggleBtn').click();
  assert.match(await page.locator('#regionDimensions').innerText(), /16×10/);
  await page.locator('#regionEditor').focus();
  await page.keyboard.press('ArrowRight');
  assert.match(await page.locator('#regionSelectionStatus').innerText(), /x 1/);
  await page.locator('#regionPreviewBtn').click();
  await page.waitForSelector('#regionResult:not(.hidden)', { timeout:60000 });
  const regionSizes = await page.evaluate(async () => {
    const size = async selector => { const img = document.querySelector(selector); await img.decode(); return [img.naturalWidth, img.naturalHeight]; };
    return { editor: await size('#regionEditorImg'), crop: await size('#regionCropImg'), result: await size('#regionResultImg') };
  });
  assert.deepEqual(regionSizes.editor, [32,20], 'selection editor keeps the original image coordinates');
  assert.deepEqual(regionSizes.crop, [8,5]);
  assert.deepEqual(regionSizes.result, [16,10], 'region preview crops before 2× inference');
  assert.deepEqual((await new AxeBuilder({ page }).analyze()).violations.map(v => v.id), [], 'region preview accessibility');
  const regionEditorBox = await page.locator('#regionEditorImg').boundingBox();
  await page.mouse.move(regionEditorBox.x + regionEditorBox.width * 0.5, regionEditorBox.y + regionEditorBox.height * 0.5);
  await page.mouse.down();
  await page.mouse.move(regionEditorBox.x + regionEditorBox.width * 0.75, regionEditorBox.y + regionEditorBox.height * 0.75, { steps: 4 });
  await page.mouse.up();
  assert.equal(await page.locator('#regionResult').isHidden(), true, 'a new selection invalidates the old preview');
  assert.match(await page.locator('#regionSelectionStatus').innerText(), /Region selected/);
  console.log('PASS upscale scale selection, output dimensions and cropped region preview');
  await page.locator('#setting-scale').selectOption('4');

  // Hold real network requests to verify new files cannot replace an in-flight image.
  const holdNextInference = async pattern => {
    let arrived, release;
    const started = new Promise(resolve => { arrived = resolve; });
    const gate = new Promise(resolve => { release = resolve; });
    const handler = async route => { arrived(); await gate; await route.continue(); };
    await page.route(pattern, handler);
    return { started, release, cleanup: () => page.unroute(pattern, handler) };
  };
  const differentFile = { name:'other.png', mimeType:'image/png', buffer:Buffer.from(png, 'base64') };
  let hold = await holdNextInference('**/api/infer/upscale');
  await page.locator('#runBtn').click(); await hold.started;
  await page.locator('#fileInput').setInputFiles(differentFile);
  assert.match(await page.locator('#toasts').innerText(), /wait/i);
  hold.release(); await page.waitForSelector('#downloadBtn:not(.hidden)', { timeout:60000 }); await hold.cleanup();
  assert.deepEqual([(await resultPixels()).width,(await resultPixels()).height],[128,80]);
  await page.locator('#fileInput').setInputFiles(differentFile);
  await page.waitForSelector('#downloadBtn.hidden', { state:'attached' });
  console.log('PASS explicit server consent, real upscale and delayed-request replacement guard');
  // Multi-select uses the same consent-protected server path and creates one ZIP-able result per image.
  const batchUpscaleHandler = route => route.fulfill({ status:200, contentType:'image/png', body:Buffer.from(png, 'base64') });
  await page.route('**/api/infer/upscale', batchUpscaleHandler);
  await page.locator('#fileInput').setInputFiles([file, differentFile]);
  await page.waitForSelector('#batchPanel:not(.hidden)');
  await page.locator('#batchRunBtn').click();
  await page.waitForSelector('#batchZipBtn:not(.hidden)', { timeout:60000 });
  assert.equal(await page.locator('#batchGrid a[download]').count(), 2);
  assert.match(await page.locator('#batchProgress').innerText(), /Done: 2 \/ 2/);
  assert.deepEqual((await new AxeBuilder({page}).analyze()).violations.map(v => v.id), [], 'upscale batch accessibility');
  await page.unroute('**/api/infer/upscale', batchUpscaleHandler);
  console.log('PASS upscale multi-file batch queue, server response handling and accessible ZIP results');

  // Real server inference, canvas output and downloads under the production CSP.
  await page.goto(base + '/tools/id-photo.html', { waitUntil:'networkidle' });
  await page.locator('#setting-format').selectOption('jpeg');
  await page.locator('#setting-printSheet').check();
  await page.locator('#fileInput').setInputFiles(file);
  await page.waitForSelector('#workspace:not(.hidden)');
  hold = await holdNextInference('**/api/infer/remove-bg?*');
  await page.locator('#runBtn').click(); await hold.started;
  await page.locator('#fileInput').setInputFiles(differentFile);
  assert.match(await page.locator('#toasts').innerText(), /wait/i);
  hold.release(); await page.waitForSelector('#downloadBtn:not(.hidden)', { timeout:60000 }); await hold.cleanup();
  assert.match(await page.locator('#statusLine').innerText(), /ID photo ready/);
  const idPhotoA11y = await new AxeBuilder({ page }).analyze();
  assert.deepEqual(idPhotoA11y.violations.map(v => ({ id:v.id, nodes:v.nodes.map(n => ({ target:n.target, summary:n.failureSummary })) })), [], 'active ID photo accessibility');
  const readDownload = async () => {
    const next = page.waitForEvent('download'); await page.locator('#downloadBtn').click();
    const item = await next; const bytes = readFileSync(await item.path());
    const info = await page.evaluate(async encoded => {
      const bytes = Uint8Array.from(atob(encoded), ch => ch.charCodeAt(0));
      const image = await createImageBitmap(new Blob([bytes], {type:'image/jpeg'}));
      return {width:image.width, height:image.height};
    }, bytes.toString('base64'));
    return { name:item.suggestedFilename(), bytes, ...info };
  };
  let photo = await readDownload();
  assert.match(photo.name, /\.jpg$/); assert.equal(photo.bytes.readUInt16BE(0), 0xffd8);
  assert.deepEqual([photo.width,photo.height],[600,600]);
  await page.locator('#viewTabs [data-view="sheet"]').click();
  assert.deepEqual((await new AxeBuilder({ page }).analyze()).violations.map(v => v.id), [], 'print sheet accessibility');
  photo = await readDownload();
  assert.match(photo.name, /-sheet\.jpg$/); assert.equal(photo.bytes.readUInt16BE(0), 0xffd8);
  assert.deepEqual([photo.width,photo.height],[2480,3508]);
  await page.reload({ waitUntil:'networkidle' });
  assert.equal(await page.locator('#setting-format').inputValue(), 'jpeg');
  assert.equal(await page.locator('#setting-printSheet').isChecked(), true);
  await page.locator('#resetBtn').click();
  assert.equal(await page.locator('#setting-format').inputValue(), 'png');
  assert.equal(await page.locator('#setting-printSheet').isChecked(), false);
  await page.locator('#fileInput').setInputFiles(file);
  await page.waitForSelector('#workspace:not(.hidden)');
  await page.locator('#runBtn').click();
  await page.waitForSelector('#downloadBtn:not(.hidden)', {timeout:60000});
  photo = await readDownload();
  assert.match(photo.name, /\.png$/);
  assert.deepEqual(Array.from(photo.bytes.subarray(0,8)), [137,80,78,71,13,10,26,10]);
  assert.deepEqual([photo.width,photo.height], [600,600]);
  const idBatchHandler = route => route.fulfill({ status:200, contentType:'image/png', body:Buffer.from(png, 'base64') });
  await page.route('**/api/infer/remove-bg?*', idBatchHandler);
  await page.locator('#fileInput').setInputFiles([file, differentFile]);
  await page.waitForSelector('#batchPanel:not(.hidden)');
  await page.locator('#batchRunBtn').click();
  await page.waitForSelector('#batchZipBtn:not(.hidden)', { timeout:60000 });
  assert.equal(await page.locator('#batchGrid a[download]').count(), 2);
  assert.match(await page.locator('#batchProgress').innerText(), /Done: 2 \/ 2/);
  assert.deepEqual((await new AxeBuilder({page}).analyze()).violations.map(v => v.id), [], 'ID photo batch accessibility');
  await page.unroute('**/api/infer/remove-bg?*', idBatchHandler);
  console.log('PASS ID photo multi-file batch queue, server response handling and accessible ZIP results');
  assert.deepEqual(errors, [], 'page errors throughout browser workflows');
  console.log('PASS real ID photo inference, JPEG and sheet downloads, accessibility, settings and delayed-request replacement guard');
  await context.close();
} finally {
  await browser?.close();
  rmSync(libs, { recursive: true, force: true });
}
