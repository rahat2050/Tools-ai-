import test from 'node:test';
import assert from 'node:assert/strict';
import { deflateSync } from 'node:zlib';
import { decodePNG, encodePNG } from '../server.js';

// These decoder fixtures use dummy CRCs: the current decoder does not validate CRCs.
function chunk(type, data = Buffer.alloc(0)) {
  const header = Buffer.alloc(8);
  header.writeUInt32BE(data.length);
  header.write(type, 4, 'ascii');
  return Buffer.concat([header, data, Buffer.alloc(4)]);
}
function png({ width, height, depth, color, raw, palette, transparency }) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0); ihdr.writeUInt32BE(height, 4); ihdr[8] = depth; ihdr[9] = color;
  return Buffer.concat([
    Buffer.from([137,80,78,71,13,10,26,10]), chunk('IHDR', ihdr),
    ...(palette ? [chunk('PLTE', palette)] : []),
    ...(transparency ? [chunk('tRNS', transparency)] : []),
    chunk('IDAT', deflateSync(raw)), chunk('IEND'),
  ]);
}

test('16-bit samples use the high byte, including alpha', () => {
  const image = png({ width:1, height:1, depth:16, color:6, raw:Buffer.from([0, 0x12,0x34, 0xab,0xcd, 0x01,0xff, 0x80,0x25]) });
  assert.deepEqual([...decodePNG(image).rgba], [0x12,0xab,0x01,0x80]);
});

test('packed PNG scanlines respect row boundaries and grayscale scaling', () => {
  const image = png({ width:3, height:2, depth:1, color:0, raw:Buffer.from([0,0b10100000, 0,0b01000000]), transparency:Buffer.from([0,1]) });
  assert.deepEqual([...decodePNG(image).rgba], [
    255,255,255,0, 0,0,0,255, 255,255,255,0,
    0,0,0,255, 255,255,255,0, 0,0,0,255,
  ]);
});

test('palette and truecolor PNG transparency use original sample values', () => {
  const indexed = png({width:2,height:1,depth:1,color:3,raw:Buffer.from([0,0b01000000]), palette:Buffer.from([12,34,56, 90,80,70]), transparency:Buffer.from([255,64])});
  assert.deepEqual([...decodePNG(indexed).rgba], [12,34,56,255, 90,80,70,64]);
  const rgb16 = png({width:1,height:1,depth:16,color:2,raw:Buffer.from([0,0x12,0x34,0x56,0x78,0x9a,0xbc]),transparency:Buffer.from([0x12,0x34,0x56,0x78,0x9a,0xbc])});
  assert.deepEqual([...decodePNG(rgb16).rgba], [0x12,0x56,0x9a,0]);
});

test('decoder rejects excessive inflation and truncated or unsupported PNG data', () => {
  const bomb = png({width:1,height:1,depth:8,color:6,raw:Buffer.alloc(1024 * 1024)});
  assert.throws(() => decodePNG(bomb), /oversized PNG/);
  const small = png({width:1,height:1,depth:8,color:6,raw:Buffer.alloc(4)});
  assert.throws(() => decodePNG(small), /truncated/);
  const valid = encodePNG(1,1,Buffer.from([1,2,3,255]));
  assert.deepEqual([...decodePNG(valid).rgba], [1,2,3,255]);
  assert.throws(() => decodePNG(valid.subarray(0,valid.length-1)), /missing image data or IEND|truncated/);
  const invalidDepth = png({width:1,height:1,depth:1,color:6,raw:Buffer.alloc(2)});
  assert.throws(() => decodePNG(invalidDepth), /bit depth/);
  const badLength = Buffer.from(valid); badLength.writeUInt32BE(0x7fffffff, 8);
  assert.throws(() => decodePNG(badLength), /chunk truncated/);
});
