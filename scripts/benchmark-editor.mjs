#!/usr/bin/env node
/* Optional, environment-specific browser benchmark. Reports measurements; never enforces a machine-dependent speed threshold. */
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { brotliDecompressSync } from 'node:zlib';
import { execFileSync, spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import chromiumPackage from '@sparticuz/chromium';
import { chromium } from 'playwright-core';

const base = process.env.BASE_URL || 'http://127.0.0.1:3111';
const require = createRequire(import.meta.url);
const libs = mkdtempSync(path.join(tmpdir(), 'toolsai-bench-'));
let browser;
try {
  const packageDir = path.dirname(require.resolve('@sparticuz/chromium/package.json'));
  const archive = brotliDecompressSync(readFileSync(path.join(packageDir, 'bin', 'al2023.tar.br')));
  const extracted = spawnSync('tar', ['xf', '-', '-C', libs], { input: archive });
  if (extracted.status !== 0) throw new Error('Could not extract Chromium runtime libraries');
  browser = await chromium.launch({ executablePath: await chromiumPackage.executablePath(), args: ['--no-sandbox', '--disable-dev-shm-usage'], env: { ...process.env, LD_LIBRARY_PATH: `${path.join(libs, 'lib')}:${process.env.LD_LIBRARY_PATH || ''}` }, headless: true });
  const page = await browser.newPage();
  const response = await page.goto(`${base}/tools/resize.html`, { waitUntil: 'networkidle' });
  assert.equal(response.status(), 200, 'Start the Tools AI server at BASE_URL before running this benchmark');
  let peakBrowserTreeRssKB = 0;
  const sampleBrowserRss = () => {
    try {
      const rows = execFileSync('ps', ['-eo', 'pid=,ppid=,rss=,args='], { encoding: 'utf8' }).split('\n').map(line => {
        const match = line.trim().match(/^(\d+)\s+(\d+)\s+(\d+)\s+(.*)$/);
        return match ? { pid:+match[1], ppid:+match[2], rss:+match[3], args:match[4] } : null;
      }).filter(Boolean);
      const roots = rows.filter(row => row.args.includes('--disable-dev-shm-usage') && !row.args.includes('--type='));
      const pids = new Set(roots.map(row => row.pid));
      let changed = true;
      while (changed) {
        changed = false;
        for (const row of rows) if (pids.has(row.ppid) && !pids.has(row.pid)) { pids.add(row.pid); changed = true; }
      }
      const rss = rows.reduce((sum, row) => sum + (pids.has(row.pid) ? row.rss : 0), 0);
      peakBrowserTreeRssKB = Math.max(peakBrowserTreeRssKB, rss);
    } catch { /* RSS sampling is optional on platforms without ps/proc support. */ }
  };
  sampleBrowserRss();
  const rssTimer = setInterval(sampleBrowserRss, 100);
  let report;
  try { report = await page.evaluate(async () => {
    const w = 4096, h = 3072;
    const source = document.createElement('canvas'); source.width = w; source.height = h;
    const sourceCtx = source.getContext('2d');
    const gradient = sourceCtx.createLinearGradient(0, 0, w, h);
    gradient.addColorStop(0, '#174e74'); gradient.addColorStop(1, '#efad59');
    sourceCtx.fillStyle = gradient; sourceCtx.fillRect(0, 0, w, h);
    const sourceBlob = await new Promise(resolve => source.toBlob(resolve, 'image/png'));
    const samples = [];
    let outputBytes = 0;
    for (let run = 0; run < 3; run++) {
      const decodeStart = performance.now();
      const bitmap = await createImageBitmap(sourceBlob);
      const decodeMs = performance.now() - decodeStart;
      const out = document.createElement('canvas'); out.width = 2048; out.height = 1536;
      const ctx = out.getContext('2d'); ctx.imageSmoothingEnabled = true;
      if ('imageSmoothingQuality' in ctx) ctx.imageSmoothingQuality = 'high';
      const drawStart = performance.now(); ctx.drawImage(bitmap, 0, 0, out.width, out.height);
      const drawMs = performance.now() - drawStart;
      const encodeStart = performance.now();
      const blob = await new Promise(resolve => out.toBlob(resolve, 'image/webp', 0.82));
      const encodeMs = performance.now() - encodeStart;
      bitmap.close?.(); out.width = out.height = 0;
      if (!blob) throw new Error('Canvas encoder returned no output');
      outputBytes = blob.size;
      samples.push({ decodeMs: +decodeMs.toFixed(1), drawMs: +drawMs.toFixed(1), encodeMs: +encodeMs.toFixed(1), totalMs: +(decodeMs + drawMs + encodeMs).toFixed(1) });
    }
    return {
      browser: navigator.userAgent,
      source: { width: w, height: h, pixels: w * h, bytes: sourceBlob.size },
      output: { width: 2048, height: 1536, pixels: 2048 * 1536, format: 'image/webp', bytes: outputBytes },
      samples,
      memory: performance.memory ? { usedJSHeapSize: performance.memory.usedJSHeapSize, totalJSHeapSize: performance.memory.totalJSHeapSize } : null,
      memoryNote: 'Peak RSS aggregates the isolated Chromium process tree from ps snapshots; it excludes the app server and can miss short-lived peaks between 100 ms samples.',
    };
  }); } finally { clearInterval(rssTimer); }
  sampleBrowserRss();
  assert.equal(report.samples.length, 3);
  assert.ok(report.output.bytes > 0);
  console.log(JSON.stringify({ note: 'Informational local benchmark; timings vary by browser, device, thermal state and workload. No speed or memory guarantee.', peakBrowserTreeRssMiB: peakBrowserTreeRssKB ? +(peakBrowserTreeRssKB / 1024).toFixed(1) : null, ...report }, null, 2));
} finally {
  await browser?.close();
  rmSync(libs, { recursive: true, force: true });
}
