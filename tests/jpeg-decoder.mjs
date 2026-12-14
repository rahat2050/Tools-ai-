import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { decodeJPEG } from '../server.js';

for (const kind of ['baseline', 'progressive']) {
  test(`${kind} JPEG decodes a real generated image`, () => {
    // 17x11 solid RGB (200,30,50), generated with Pillow quality 90.
    const image = decodeJPEG(readFileSync(new URL(`./fixtures/${kind}.jpg`, import.meta.url)));
    assert.deepEqual([image.w,image.h], [17,11]);
    assert.ok(Math.abs(image.rgba[0] - 200) <= 5);
    assert.ok(Math.abs(image.rgba[1] - 30) <= 5);
    assert.ok(Math.abs(image.rgba[2] - 50) <= 5);
    assert.equal(image.rgba[3], 255);
  });
}
function jpegFrame(width,height,sampling=0x11,components=1) {
  return Buffer.from([0xff,0xd8,0xff,0xc0,0,11,8,height>>8,height&255,width>>8,width&255,components,1,sampling,0,0xff,0xd9]);
}
test('JPEG frame dimensions, components and sampling are checked before allocation', () => {
  assert.throws(() => decodeJPEG(jpegFrame(65535,65535)), /dimensions too large/);
  assert.throws(() => decodeJPEG(jpegFrame(1,1,0)), /sampling factors/);
  assert.throws(() => decodeJPEG(jpegFrame(1,1,0x55)), /sampling factors/);
  assert.throws(() => decodeJPEG(jpegFrame(1,1,0x11,4)), /component count/);
  assert.throws(() => decodeJPEG(Buffer.from([0xff,0xd8,0xff,0xc0,0xff,0xff])), /segment length/);
});
