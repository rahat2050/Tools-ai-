import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { drawBorder, borderOutput } from '../public/js/border-canvas.js';
import { renderControls } from '../public/js/controls.js';

function mockCanvas() {
  const calls = [];
  const ctx = new Proxy({}, {
    get(target, key) { return target[key] || ((...args) => calls.push([key, ...args])); },
    set(target, key, value) { target[key] = value; return true; },
  });
  return { width: 0, height: 0, calls, getContext: () => ctx };
}

test('border keeps the complete image, clips rounded corners and handles inner border', () => {
  const canvas = mockCanvas();
  const bitmap = { width: 100, height: 50 };
  drawBorder(canvas, bitmap, { borderWidth: 10, inner: true, innerWidth: 4, rounded: true, radius: 20, format: 'png' });
  assert.equal(canvas.width, 128);
  assert.equal(canvas.height, 78);
  assert.ok(canvas.calls.some(c => c[0] === 'clip'));
  assert.ok(canvas.calls.some(c => c[0] === 'quadraticCurveTo'));
  assert.deepEqual(canvas.calls.find(c => c[0] === 'drawImage'), ['drawImage', bitmap, 14, 14]);
});

test('border output uses correct format and quality for single and batch', () => {
  assert.deepEqual(borderOutput({ format: 'webp', quality: 80 }), { mime: 'image/webp', ext: 'webp', quality: 0.8 });
  assert.deepEqual(borderOutput({ format: 'jpeg', quality: 92 }), { mime: 'image/jpeg', ext: 'jpg', quality: 0.92 });
  assert.deepEqual(borderOutput({ format: 'png', quality: 50 }), { mime: 'image/png', ext: 'png', quality: undefined });
  const canvas = mockCanvas();
  drawBorder(canvas, { width: 4, height: 4 }, { format: 'jpeg', rounded: false });
  assert.equal(canvas.calls.some(c => c[0] === 'clip'), false);
});

test('schema controls have accessible labels and reset syncs state and display', () => {
  const dom = new JSDOM('<div id="controls"></div>');
  const oldDocument = globalThis.document;
  globalThis.document = dom.window.document;
  try {
    const schema = [
      { key: 'width', type: 'slider', label: 'Width', min: 0, max: 100, step: 1 },
      { key: 'rounded', type: 'toggle', label: 'Rounded' },
    ];
    const values = { width: 10, rounded: 'false' };
    const controls = renderControls(document.getElementById('controls'), schema, values);
    const [width, rounded] = document.querySelectorAll('input');
    assert.equal(width.labels[0].textContent, 'Width10');
    assert.ok([...rounded.labels].some(label => label.textContent === 'Rounded'));
    assert.equal(rounded.checked, false);
    width.value = '40';
    width.dispatchEvent(new dom.window.Event('input'));
    assert.equal(values.width, 40);
    controls.setValue('width', 10);
    controls.setValue('rounded', false);
    assert.equal(width.value, '10');
    assert.equal(values.width, 10);
    width.value = '22';
    width.dispatchEvent(new dom.window.Event('input'));
    assert.equal(values.width, 22);
  } finally {
    globalThis.document = oldDocument;
    dom.window.close();
  }
});

test('disabled account functions fail closed and sign-out preserves old records', async () => {
  const dom = new JSDOM('', { url: 'http://localhost/' });
  const oldDocument = globalThis.document;
  const oldStorage = globalThis.localStorage;
  const oldEvent = globalThis.CustomEvent;
  try {
    globalThis.document = dom.window.document;
    globalThis.localStorage = dom.window.localStorage;
    globalThis.CustomEvent = dom.window.CustomEvent;
    localStorage.setItem('toolsai.account.v1', JSON.stringify({ username: 'legacy' }));
    const store = await import('../public/js/store.js');
    await assert.rejects(store.createAccount('name', 'password123'), /temporarily unavailable/);
    await assert.rejects(store.signIn('name', 'password123'), /temporarily unavailable/);
    await assert.rejects(store.exportEncryptedBackup('password123'), /temporarily unavailable/);
    store.signOut();
    assert.match(localStorage.getItem('toolsai.account.v1'), /legacy/);
  } finally {
    globalThis.document = oldDocument;
    globalThis.localStorage = oldStorage;
    globalThis.CustomEvent = oldEvent;
    dom.window.close();
  }
});
