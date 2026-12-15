import test from 'node:test';
import assert from 'node:assert/strict';

const moduleUrl = new URL('../public/js/image-input.js?orientation-test', import.meta.url);

test('image decoding requests EXIF orientation and falls back for older browsers', async () => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'createImageBitmap');
  const calls = [];
  const bitmap = { width: 12, height: 8, close() {} };
  globalThis.createImageBitmap = async (...args) => {
    calls.push(args);
    return bitmap;
  };

  try {
    const { decodeImage } = await import(moduleUrl);
    const result = await decodeImage({ name: 'phone.jpg' });
    assert.equal(result, bitmap);
    assert.equal(calls.length, 1);
    assert.deepEqual(calls[0][1], { imageOrientation: 'from-image' });

    calls.length = 0;
    let attempt = 0;
    globalThis.createImageBitmap = async (...args) => {
      calls.push(args);
      if (++attempt === 1) throw new TypeError('options unsupported');
      return bitmap;
    };
    assert.equal(await decodeImage({ name: 'older-browser.jpg' }), bitmap);
    assert.equal(calls.length, 2);
    assert.deepEqual(calls[1], [{ name: 'older-browser.jpg' }]);
  } finally {
    if (original) Object.defineProperty(globalThis, 'createImageBitmap', original);
    else delete globalThis.createImageBitmap;
  }
});
