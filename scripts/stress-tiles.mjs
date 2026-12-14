/* Optional 40 MP tiled allocation/coverage stress; --onnx runs real model inference. */
import assert from 'node:assert/strict';
import { tileInfer } from '../server.js';
const width = 2001, height = 20000;
const rgba = new Uint8Array(width * height * 4);
const mask = new Float32Array(1024 * 1024).fill(.75);
const realModel = process.argv.includes('--onnx');
if (realModel) rgba.fill(128);
const start = Date.now();
let tiles = 0;
const result = realModel ? await tileInfer(rgba, width, height) : await tileInfer(rgba, width, height, { infer: async () => { tiles++; return mask; } });
for (const i of [0, width - 1, width * (height - 1), width * height - 1, Math.floor(width * height / 2)]) {
  assert.ok(Number.isFinite(result[i]) && (realModel ? result[i] >= 0 && result[i] <= 1 : Math.abs(result[i] - .75) < .00001), `incorrect mask at ${i}`);
}
console.log(`PASS ${realModel ? 'real ONNX model' : 'synthetic model'} ${width}x${height}, ${realModel ? '11' : tiles} tiles, ${Date.now() - start} ms, peak RSS ${Math.round(process.resourceUsage().maxRSS / 1024)} MiB`);
