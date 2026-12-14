import test from 'node:test';
import assert from 'node:assert/strict';
import { tileStarts, tileWeight } from '../tile-utils.js';

test('tile plans cover short, exact, long and extreme aspect dimensions without zero-weight borders', () => {
  const size = 2048, overlap = 64;
  for (const length of [1, 32, 2047, 2048, 2049, 4000, 4096, 40001]) {
    const starts = tileStarts(length,size,overlap);
    const weights = new Float32Array(length);
    for (const start of starts) {
      assert.ok(start >= 0 && start < length);
      const width = Math.min(size,length - start);
      for (let p = 0; p < width; p++) weights[start + p] += tileWeight(p,width,start,length,overlap);
    }
    for (let i = 0; i < length; i++) assert.ok(weights[i] > 0, `length ${length} pixel ${i}`);
  }
});

test('tile compositor handles short axes and preserves outer boundaries', async () => {
  const { tileInfer } = await import('../server.js');
  const mask = new Float32Array(1024 * 1024).fill(.8);
  for (const [width,height] of [[3,23],[23,3],[17,19]]) {
    const rgba = new Uint8Array(width * height * 4);
    const calls = [];
    const result = await tileInfer(rgba,width,height,{tileSize:8,overlap:2,infer:async (tile,w,h) => { calls.push([w,h,tile.length]); return mask; }});
    assert.equal(result.length,width * height);
    assert.ok(calls.length > 1);
    for (const [w,h,size] of calls) { assert.ok(w > 0 && h > 0 && w <= 8 && h <= 8); assert.equal(size,w*h*4); }
    for (const value of result) assert.ok(Math.abs(value - .8) < .00001);
  }
});

test('tiled work stops before the next tile when aborted', async () => {
  const { tileInfer } = await import('../server.js');
  const controller = new AbortController(); let calls = 0;
  await assert.rejects(tileInfer(new Uint8Array(20 * 3 * 4),20,3,{
    tileSize:8,overlap:2,signal:controller.signal,
    infer:async () => { calls++; controller.abort(); return new Float32Array(1024 * 1024); },
  }), /abort/i);
  assert.equal(calls,1);
});
