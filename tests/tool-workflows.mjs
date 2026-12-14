import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { URL as NodeURL } from 'node:url';
import { JSDOM } from 'jsdom';

const registry = JSON.parse(readFileSync(new NodeURL('../config/tools.json', import.meta.url)));
const cases = [
  ['crop', 'right', 50], ['resize', 'percent', 25], ['rotate', 'rotate', '90'],
  ['adjust', 'brightness', 150], ['filter', 'filter', 'invert'],
  ['grayscale', 'invert', true], ['text-overlay', 'alpha', 0],
  ['compress', 'quality', 50], ['border', 'borderWidth', 40],
];
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));

test('single and batch apply matching tool transformations and reset dynamic controls', async () => {
  const originals = new Map();
  const set = (key, value) => {
    if (!originals.has(key)) originals.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, { value, configurable: true, writable: true });
  };
  try {
    for (const [name, key, value] of cases) {
      const html = readFileSync(new NodeURL(`../public/tools/${name}.html`, import.meta.url), 'utf8');
      const dom = new JSDOM(html, { url: 'http://localhost/' });
      const win = dom.window;
      for (const k of ['window', 'document', 'location', 'localStorage', 'navigator', 'HTMLElement', 'Element', 'Event', 'CustomEvent', 'Blob', 'File', 'Image', 'HTMLCanvasElement', 'MutationObserver']) set(k, k === 'window' ? win : win[k]);
      set('fetch', async () => ({ ok: true, json: async () => registry }));
      set('createImageBitmap', async () => ({ width: 100, height: 80, close() {} }));
      win.URL.createObjectURL = () => 'blob:test';
      win.URL.revokeObjectURL = () => {};
      set('URL', win.URL);
      const outputs = [];
      win.HTMLCanvasElement.prototype.getContext = function () {
        if (this._ctx) return this._ctx;
        const canvas = this;
        const target = { ops: [], getImageData: () => ({ data: new Uint8ClampedArray([30, 100, 200, 255]) }) };
        this._ctx = new Proxy(target, {
          get(t, k) {
            if (k in t) return t[k];
            return (...args) => { if (['drawImage', 'putImageData', 'rotate', 'scale', 'fillText', 'strokeText'].includes(k)) t.ops.push([k, ...args.map(arg => arg?.data ? Array.from(arg.data) : typeof arg === 'object' ? 'bitmap' : arg)]); };
          },
          set(t, k, v) { t[k] = v; if (k === 'globalAlpha') t.ops.push([k, v]); return true; },
        });
        return this._ctx;
      };
      win.HTMLCanvasElement.prototype.toDataURL = () => 'data:image/png;base64,AA==';
      win.HTMLCanvasElement.prototype.toBlob = function (callback, type, quality) {
        outputs.push({ width: this.width, height: this.height, ops: this._ctx?.ops, type, quality });
        callback(new win.Blob(['png'], { type }));
      };
      await import(new NodeURL(`../public/js/${name}.js?workflow`, import.meta.url));
      await delay(20);
      const tool = registry.tools.find(t => t.id === name);
      const setting = tool.settings.find(s => s.key === key);
      const labels = [...document.querySelectorAll('#sideControls label.lbl')];
      const label = labels.find(el => el.querySelector('span')?.textContent === setting.label);
      assert.ok(label, `${name}: control for ${key}`);
      const input = document.getElementById(label.htmlFor);
      const file = new win.File(['image'], 'a.png', { type: 'image/png' });
      const fileInput = document.getElementById('fileInput');
      Object.defineProperty(fileInput, 'files', { configurable: true, value: [file] });
      fileInput.dispatchEvent(new win.Event('change'));
      await delay(30);
      if (input.type === 'checkbox') input.checked = value;
      else input.value = value;
      input.dispatchEvent(new win.Event(input.tagName === 'SELECT' || input.type === 'checkbox' ? 'change' : 'input', { bubbles: true }));
      assert.equal(document.getElementById('downloadBtn').classList.contains('hidden'), true, `${name}: old single output unavailable during settings change`);
      await delay(400);
      assert.ok(outputs.length, `${name}: single output`);
      const single = outputs.at(-1);
      outputs.length = 0;
      Object.defineProperty(fileInput, 'files', { configurable: true, value: [file, file] });
      fileInput.dispatchEvent(new win.Event('change'));
      await delay(30);
      document.getElementById('batchRunBtn').click();
      await delay(30);
      assert.equal(outputs.length, 2, `${name}: two batch outputs`);
      assert.deepEqual(outputs[0], single, `${name}: batch output matches single-image operation`);
      if (name === 'crop') assert.equal(single.width, 50);
      if (name === 'resize') assert.equal(single.width, 25);
      if (name === 'rotate') assert.equal(single.width, 80);
      if (name === 'text-overlay') assert.ok(single.ops.some(op => op[0] === 'globalAlpha' && op[1] === 0));
      if (input.type === 'checkbox') input.checked = setting.default;
      else input.value = setting.default;
      input.dispatchEvent(new win.Event(input.tagName === 'SELECT' || input.type === 'checkbox' ? 'change' : 'input', { bubbles: true }));
      assert.equal(document.querySelectorAll('#batchGrid a[download]').length, 0, `${name}: changed settings discard old downloads`);
      assert.equal(document.getElementById('batchZipBtn').classList.contains('hidden'), true, `${name}: stale ZIP hidden`);
      assert.match(document.getElementById('batchProgress').textContent, /Run the batch again/);
      document.getElementById('resetBtn').click();
      const expected = setting.default;
      assert.equal(input.type === 'checkbox' ? input.checked : input.value, input.type === 'checkbox' ? expected : String(expected), `${name}: reset restores ${key}`);
      win.close();
    }
  } finally {
    for (const [key, descriptor] of originals) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor); else delete globalThis[key];
    }
  }
});
