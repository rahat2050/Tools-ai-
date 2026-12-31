import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { URL as NodeURL } from 'node:url';
import { JSDOM } from 'jsdom';

const registry = JSON.parse(readFileSync(new NodeURL('../config/tools.json', import.meta.url)));
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));

for (const tool of ['id-photo', 'upscale']) {
  test(`${tool} sends the API-compatible request and enables a completed download`, async () => {
    const html = readFileSync(new NodeURL(`../public/tools/${tool}.html`, import.meta.url), 'utf8');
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
      class FakeImage {
        constructor() { this.width = 600; this.height = 600; }
        set src(value) { this._src = value; queueMicrotask(() => this.onload?.()); }
        get src() { return this._src; }
      }
      set('Image', FakeImage);
      set('createImageBitmap', async file => ({ width: file?._testWidth || 640, height: file?._testHeight || 320, close() {} }));
      win.URL.createObjectURL = () => 'blob:test';
      win.URL.revokeObjectURL = () => {};
      set('URL', win.URL);
      const encoded = [];
      win.HTMLCanvasElement.prototype.getContext = function () {
        const canvas = this;
        return new Proxy({ getImageData: () => ({ data: new Uint8ClampedArray(canvas.width * canvas.height * 4) }) }, { get: (obj, key) => obj[key] || (() => {}), set: (obj, key, value) => { obj[key] = value; return true; } });
      };
      win.HTMLCanvasElement.prototype.toDataURL = () => 'data:image/png;base64,AA==';
      win.HTMLCanvasElement.prototype.toBlob = function (callback, type) {
        encoded.push({ width: this.width, height: this.height, type });
        const blob = new win.Blob(['test'], { type });
        blob._testWidth = this.width;
        blob._testHeight = this.height;
        callback(blob);
      };
      const requests = [];
      set('fetch', async (url, options = {}) => {
        if (url === '/api/tools') return { ok: true, json: async () => registry };
        assert.ok(!String(url).startsWith('data:'), 'production CSP disallows fetching data URLs');
        requests.push({ url: String(url), ...options });
        return { ok: true, headers: { get: () => 'image/png' }, blob: async () => new win.Blob(['png'], { type: 'image/png' }) };
      });
      await import(new NodeURL(`../public/js/${tool}.js?aiwork`, import.meta.url));
      await delay(25);
      const setting = document.getElementById(tool === 'id-photo' ? 'setting-format' : 'setting-maxIn');
      setting.value = tool === 'id-photo' ? 'jpeg' : '256';
      setting.dispatchEvent(new win.Event('change'));
      assert.equal(JSON.parse(win.localStorage.getItem('toolsai.settings.v1')).tools[tool][tool === 'id-photo' ? 'format' : 'maxIn'], setting.value);
      const file = new win.File(['image'], 'portrait.jpg', { type: 'image/jpeg' });
      file._testWidth = 640;
      file._testHeight = 320;
      const input = document.getElementById('fileInput');
      Object.defineProperty(input, 'files', { configurable: true, value: [file] });
      input.dispatchEvent(new win.Event('change'));
      await delay(20); // image validation is asynchronous
      document.getElementById('runBtn').click();
      await delay(50);
      assert.equal(requests.length, 1);
      if (tool === 'id-photo') {
        assert.match(requests[0].url, /w=640&h=320/);
        assert.equal(requests[0].headers['Content-Type'], 'application/octet-stream');
        assert.equal(requests[0].body.byteLength, 640 * 320 * 4);
        assert.ok(encoded.some(e => e.type === 'image/jpeg'), 'JPEG is actually encoded');
        assert.ok(document.querySelector('#resultPreview img').alt, 'result preview has an accessible name');
      } else {
        assert.equal(requests[0].url, '/api/infer/upscale');
        assert.equal(requests[0].headers['Content-Type'], 'image/png');
        assert.equal(requests[0].body.type, 'image/png');
        assert.ok(encoded.some(e => e.width === 256 && e.height === 128));
        document.querySelector('#viewTabs [data-view="original"]').click();
        assert.equal(document.getElementById('viewOriginal').classList.contains('hidden'), false);
        const scaleSetting = document.getElementById('setting-scale');
        assert.ok(scaleSetting, 'upscale exposes a scale setting');
        scaleSetting.value = '2';
        scaleSetting.dispatchEvent(new win.Event('change'));
        assert.match(document.getElementById('outputDimensions').textContent, /512×256/);
        document.getElementById('runBtn').click();
        await delay(50);
        assert.equal(requests.length, 2);
        assert.equal(requests[1].url, '/api/infer/upscale?scale=2');
        document.getElementById('regionToggleBtn').click();
        assert.equal(document.getElementById('regionPanel').classList.contains('hidden'), false);
        assert.match(document.getElementById('regionDimensions').textContent, /128×128/);
        document.getElementById('regionEditor').dispatchEvent(new win.KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
        assert.match(document.getElementById('regionSelectionStatus').textContent, /x 1/);
        document.getElementById('regionPreviewBtn').click();
        await delay(50);
        assert.equal(requests.length, 3);
        assert.equal(requests[2].url, '/api/infer/upscale?scale=2');
        assert.equal(encoded.at(-1).width, 64);
        assert.equal(encoded.at(-1).height, 64);
        assert.equal(document.getElementById('regionResult').classList.contains('hidden'), false);
      }
      assert.equal(document.getElementById('downloadBtn').classList.contains('hidden'), false);
    } finally {
      dom.window.close();
      for (const [key, descriptor] of originals) {
        if (descriptor) Object.defineProperty(globalThis, key, descriptor); else delete globalThis[key];
      }
    }
  });
}

test('face-blur stays fail-closed while detector quality review is pending', async () => {
  const html = readFileSync(new NodeURL('../public/tools/face-blur.html', import.meta.url), 'utf8');
  const dom = new JSDOM(html, { url: 'http://localhost/tools/face-blur.html' });
  const win = dom.window;
  const originals = new Map();
  const set = (key, value) => {
    if (!originals.has(key)) originals.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, { value, configurable: true, writable: true });
  };
  try {
    for (const key of ['window', 'document', 'location', 'localStorage', 'navigator', 'HTMLElement', 'Element', 'Event', 'CustomEvent', 'MutationObserver']) set(key, key === 'window' ? win : win[key]);
    const requests = [];
    set('fetch', async (url, options = {}) => {
      if (url === '/api/tools') return { ok: true, json: async () => registry };
      requests.push({ url: String(url), ...options });
      throw new Error('unexpected request from a planned tool');
    });
    await import(new NodeURL('../public/js/face-blur.js?aiwork-planned', import.meta.url));
    await delay(25);
    assert.equal(document.getElementById('fileInput').disabled, true);
    assert.equal(document.getElementById('runBtn').disabled, true);
    assert.equal(document.getElementById('dropzone').getAttribute('aria-disabled'), 'true');
    assert.equal(document.getElementById('modelNotice').classList.contains('hidden'), false);
    document.getElementById('runBtn').click();
    await delay(25);
    assert.equal(requests.length, 0, 'planned privacy tool must not upload');
  } finally {
    dom.window.close();
    for (const [key, descriptor] of originals) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor); else delete globalThis[key];
    }
  }
});
