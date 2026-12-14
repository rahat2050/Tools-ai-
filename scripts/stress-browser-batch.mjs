/* Optional resource-intensive browser check; requires the app server and the same
   test-only dependencies as check-browser. Numbers are synthetic, not guarantees. */
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { brotliDecompressSync } from 'node:zlib';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import chromiumPackage from '@sparticuz/chromium';
import { chromium } from 'playwright-core';

const base = process.env.BASE_URL || 'http://127.0.0.1:3111';
const require = createRequire(import.meta.url);
const libs = mkdtempSync(path.join(tmpdir(), 'toolsai-batch-chrome-'));
let browser, interval;
let peakRssKiB = 0;
function sampleChildRss() {
  const result = spawnSync('ps', ['-eo','pid=,ppid=,rss='], {encoding:'utf8'});
  if (result.status !== 0) return;
  const rows = result.stdout.trim().split('\n').map(line => line.trim().split(/\s+/).map(Number)).filter(row => row.length === 3 && row.every(Number.isFinite));
  const descendants = new Set([process.pid]);
  let changed;
  do { changed = false; for (const [pid, ppid] of rows) if (descendants.has(ppid) && !descendants.has(pid)) { descendants.add(pid); changed = true; } } while (changed);
  const total = rows.filter(([pid]) => pid !== process.pid && descendants.has(pid)).reduce((sum, row) => sum + row[2], 0);
  peakRssKiB = Math.max(peakRssKiB, total);
}
try {
  const dir = path.dirname(require.resolve('@sparticuz/chromium/package.json'));
  const archive = brotliDecompressSync(readFileSync(path.join(dir,'bin','al2023.tar.br')));
  if (spawnSync('tar',['xf','-','-C',libs],{input:archive}).status !== 0) throw new Error('Failed to extract Chromium libraries');
  const env = { ...process.env, LD_LIBRARY_PATH:`${path.join(libs,'lib')}:${process.env.LD_LIBRARY_PATH || ''}` };
  browser = await chromium.launch({executablePath:await chromiumPackage.executablePath(),args:['--no-sandbox','--disable-dev-shm-usage'],env,headless:true});
  const context = await browser.newContext({viewport:{width:1000,height:800}});
  await context.addInitScript(() => {
    const decode = window.createImageBitmap;
    window.__bitmapStats = {active:0, max:0, created:0, closed:0};
    window.createImageBitmap = async (...args) => {
      const bitmap = await decode(...args);
      const stats = window.__bitmapStats;
      stats.created++; stats.active++; stats.max = Math.max(stats.max, stats.active);
      const close = bitmap.close.bind(bitmap);
      let closed = false;
      bitmap.close = () => { if (!closed) { closed = true; stats.active--; stats.closed++; } return close(); };
      return bitmap;
    };
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  let uploads = 0;
  page.on('request', request => { if (request.url().includes('/api/infer/')) uploads++; });
  await page.goto(base + '/tools/border.html',{waitUntil:'networkidle'});
  await page.getByRole('slider',{name:/Border width/}).evaluate(el => {el.value='0'; el.dispatchEvent(new Event('input',{bubbles:true}));});
  const png = await page.evaluate(() => {
    const canvas = document.createElement('canvas'); canvas.width = 2000; canvas.height = 2000;
    const ctx = canvas.getContext('2d'); ctx.fillStyle='#b33'; ctx.fillRect(0,0,1000,2000); ctx.fillStyle='#36b'; ctx.fillRect(1000,0,1000,2000);
    return canvas.toDataURL('image/png').split(',')[1];
  });
  const bytes = Buffer.from(png,'base64');
  const files = Array.from({length:12},(_,i) => ({name:`synthetic-${i+1}.png`,mimeType:'image/png',buffer:bytes}));
  sampleChildRss();
  interval = setInterval(sampleChildRss, 200);
  const start = Date.now();
  await page.locator('#fileInput').setInputFiles(files);
  await page.waitForSelector('#batchPanel:not(.hidden)',{timeout:60000});
  const afterLoad = await page.evaluate(() => ({...window.__bitmapStats}));
  assert.deepEqual(afterLoad,{active:0,max:1,created:12,closed:12});
  await page.locator('#batchRunBtn').click();
  await page.locator('#batchGrid .batch-item.done a[download]').nth(11).waitFor({timeout:120000});
  const stats = await page.evaluate(() => ({...window.__bitmapStats}));
  assert.deepEqual(stats,{active:0,max:1,created:24,closed:24});
  const dimensions = await page.evaluate(async () => {
    const blob = await (await fetch(document.querySelector('#batchGrid a[download]').href)).blob();
    const image = await createImageBitmap(blob);
    const result = [image.width,image.height]; image.close(); return result;
  });
  assert.deepEqual(dimensions,[2000,2000]);
  assert.equal(uploads,0);
  assert.deepEqual(errors,[]);
  sampleChildRss();
  console.log(`PASS 12 synthetic 2000x2000 images (48 MP aggregate): ${Date.now()-start} ms; bitmap max=${stats.max}; sampled descendant RSS peak ~${Math.round(peakRssKiB / 1024)} MiB`);
  console.log('RSS is a sampled process sum, includes browser overhead, and is not a device limit or image-quality test.');
  await context.close();
} finally {
  if (interval) clearInterval(interval);
  await browser?.close();
  rmSync(libs,{recursive:true,force:true});
}
