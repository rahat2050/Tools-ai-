import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { URL as NodeURL } from 'node:url';
import { JSDOM } from 'jsdom';

const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
test('server-composited backgrounds honor output format, size and batch mode', async () => {
  const registry = JSON.parse(readFileSync(new NodeURL('../config/tools.json', import.meta.url)));
  const html = readFileSync(new NodeURL('../public/tools/remove-bg.html', import.meta.url), 'utf8');
  const dom = new JSDOM(html, { url: 'http://localhost/' });
  const win = dom.window;
  win.confirm = () => true;
  const originals = new Map();
  const set = (key, value) => {
    if (!originals.has(key)) originals.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, { value, configurable: true, writable: true });
  };
  try {
    for (const key of ['window', 'document', 'location', 'localStorage', 'navigator', 'HTMLElement', 'Element', 'Event', 'CustomEvent', 'Blob', 'File', 'HTMLCanvasElement', 'MutationObserver']) set(key, key === 'window' ? win : win[key]);
    localStorage.setItem('toolsai.settings.v1', JSON.stringify({ global: { lang: 'en' }, tools: { 'remove-bg': {
      runMode: 'server', matting: true, background: 'custom', bgColor: '#ff0000', format: 'webp', maxScale: 'original',
    } } }));
    let releaseSlow, releaseRerender, holdRerender = false, pendingRerenders = 0, maxPendingRerenders = 0;
    let liveFiles = 0, maxLiveFiles = 0;
    const slowDecode = new Promise(resolve => { releaseSlow = resolve; });
    const rerenderGate = new Promise(resolve => { releaseRerender = resolve; });
    set('createImageBitmap', async input => {
      if (input?.name === 'slow.jpg') await slowDecode;
      if (holdRerender && input?.name === 'portrait.jpg') {
        pendingRerenders++; maxPendingRerenders = Math.max(maxPendingRerenders, pendingRerenders);
        await rerenderGate; pendingRerenders--;
      }
      const isFile = !!input?.name;
      if (isFile) { liveFiles++; maxLiveFiles = Math.max(maxLiveFiles, liveFiles); }
      let closed = false;
      return { width: input?.name === 'slow.jpg' ? 8 : 640, height: input?.name === 'slow.jpg' ? 8 : 320,
        close() { if (!closed && isFile) { closed = true; liveFiles--; } } };
    });
    win.URL.createObjectURL = () => 'blob:test';
    win.URL.revokeObjectURL = () => {};
    set('URL', win.URL);
    const outputs = [];
    win.HTMLCanvasElement.prototype.getContext = function () {
      if (this._ctx) return this._ctx;
      const canvas = this;
      const target = { fills: [], getImageData: () => ({ data: new Uint8ClampedArray(canvas.width * canvas.height * 4) }) };
      this._ctx = new Proxy(target, {
        get(obj, key) {
          if (key in obj) return obj[key];
          if (key === 'fillRect') return () => obj.fills.push([obj.fillStyle, obj.globalCompositeOperation]);
          return () => {};
        },
        set(obj, key, value) { obj[key] = value; return true; },
      });
      return this._ctx;
    };
    win.HTMLCanvasElement.prototype.toDataURL = () => 'data:image/png;base64,AA==';
    win.HTMLCanvasElement.prototype.toBlob = function (callback, type) {
      outputs.push({ width: this.width, height: this.height, type, fills: this._ctx?.fills });
      callback(new win.Blob(['png'], { type }));
    };
    const requests = [];
    let unblock;
    let firstRun = new Promise(resolve => { unblock = resolve; });
    set('fetch', async (url, options = {}) => {
      if (url === '/api/tools') return { ok: true, json: async () => registry };
      requests.push({ url: String(url), ...options });
      if (firstRun) { await firstRun; firstRun = null; }
      return { ok: true, headers: { get: () => 'image/png' }, blob: async () => new win.Blob(['png'], { type: 'image/png' }) };
    });
    await import(new NodeURL('../public/js/remove-bg.js?workflow', import.meta.url));
    await delay(30);
    const file = new win.File(['image'], 'portrait.jpg', { type: 'image/jpeg' });
    const input = document.getElementById('fileInput');
    Object.defineProperty(input, 'files', { configurable: true, value: [file] });
    input.dispatchEvent(new win.Event('change'));
    await delay(20);
    const byLabel = label => Array.from(document.querySelectorAll('#sideControls label')).find(el => el.textContent.includes(label))?.control;
    const mode = byLabel('Run on');
    mode.value = 'local'; mode.dispatchEvent(new win.Event('change'));
    document.getElementById('runBtn').click();
    await delay(10);
    assert.equal(requests.length, 0, 'local matting is refused instead of silently ignored');
    assert.match(document.getElementById('toasts').textContent, /only in Server mode/);
    mode.value = 'server'; mode.dispatchEvent(new win.Event('change'));
    document.getElementById('runBtn').click();
    await delay(20);
    assert.equal(requests.length, 1);
    assert.equal(mode.disabled, true, 'settings are locked during inference');
    input.dispatchEvent(new win.Event('change'));
    await delay(10);
    assert.match(document.getElementById('toasts').textContent, /current operation/);
    unblock();
    await delay(60);
    assert.equal(mode.disabled, false);
    assert.equal(requests.length, 1);
    let output = outputs.find(o => o.type === 'image/webp');
    assert.ok(output, 'server result is re-encoded');
    assert.deepEqual([output.width, output.height], [640, 320]);
    assert.deepEqual(output.fills, [['#ff0000', 'destination-over']]);
    const slow = new win.File(['slow'], 'slow.jpg', { type:'image/jpeg' });
    Object.defineProperty(input, 'files', { configurable:true, value:[slow] });
    input.dispatchEvent(new win.Event('change'));
    document.getElementById('runBtn').click();
    releaseSlow();
    await delay(60);
    assert.equal(requests.length, 2);
    output = outputs.filter(o => o.type === 'image/webp').at(-1);
    assert.deepEqual([output.width, output.height], [640, 320], 'old pending decode cannot replace the running image');
    const threshold = byLabel('Foreground threshold');
    threshold.value = '0.7'; threshold.dispatchEvent(new win.Event('input'));
    assert.equal(document.getElementById('downloadBtn').classList.contains('hidden'), true, 'server composite invalidated after mask settings change');
    document.getElementById('runBtn').click();
    await delay(60);
    assert.equal(requests.length, 3);
    assert.equal(document.getElementById('downloadBtn').classList.contains('hidden'), false);
    outputs.length = 0;
    Object.defineProperty(input, 'files', { configurable: true, value: [file, file] });
    input.dispatchEvent(new win.Event('change'));
    await delay(20);
    assert.equal(liveFiles, 0, 'batch retains no decoded full-size input after thumbnails');
    maxLiveFiles = 0;
    document.getElementById('batchRunBtn').click();
    await delay(70);
    assert.equal(requests.length, 5);
    assert.equal(outputs.filter(o => o.type === 'image/webp').length, 2);
    assert.equal(document.getElementById('zipBtn').classList.contains('hidden'), false);
    assert.equal(liveFiles,0);
    assert.equal(maxLiveFiles,1,'batch processes one full-size source at a time');
    holdRerender = true;
    const background = byLabel('Background');
    for (const value of ['white','black','custom','white']) {
      background.value = value; background.dispatchEvent(new win.Event('change'));
    }
    assert.equal(document.getElementById('zipBtn').classList.contains('hidden'), true, 'ZIP hidden while regenerating');
    assert.equal(maxPendingRerenders,1, 'rapid setting changes are coalesced');
    holdRerender = false; releaseRerender();
    await delay(60);
    assert.equal(liveFiles,0);
    assert.equal(document.getElementById('zipBtn').classList.contains('hidden'), false);
    threshold.value = '0.6'; threshold.dispatchEvent(new win.Event('input'));
    await delay(10);
    assert.equal(document.getElementById('zipBtn').classList.contains('hidden'), true, 'batch server composites invalidated too');
    assert.equal(document.querySelectorAll('#batchGrid a:not(.hidden)').length, 0);
    await delay(1000); // allow the single-run progress reset timer to settle
  } finally {
    dom.window.close();
    for (const [key, descriptor] of originals) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor); else delete globalThis[key];
    }
  }
});
