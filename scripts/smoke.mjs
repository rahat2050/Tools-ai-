/**
 * Tools AI smoke test (zero dependencies).
 *
 *  1. assembles v1/isnet-small.part0{0,1,2} and verifies sha256 against v1/manifest.json
 *  2. loads the model through the vendored onnxruntime-web node entry (WASM backend)
 *  3. runs a deterministic synthetic image and asserts a clean bimodal mask
 *
 * Usage: node scripts/smoke.mjs
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const manifest = JSON.parse(readFileSync(path.join(ROOT, 'v1', 'manifest.json'), 'utf8'));

/* 1 — model assembly + checksum */
const modelMeta = manifest.models['isnet-small'];
const parts = modelMeta.parts.map((p) => readFileSync(path.join(ROOT, 'v1', p)));
const model = Buffer.concat(parts);
const sha = crypto.createHash('sha256').update(model).digest('hex');
if (sha !== modelMeta.sha256 || model.length !== modelMeta.size) {
  console.error(`FAIL model checksum: got ${sha} (${model.length}B), want ${modelMeta.sha256} (${modelMeta.size}B)`);
  process.exit(1);
}
console.log(`ok  model assembled + verified (${model.length} bytes)`);

/* 2 — engine */
const ort = await import(path.join(ROOT, 'vendor', 'ort.node.min.mjs'));
ort.env.wasm.wasmPaths = path.join(ROOT, 'v1') + path.sep;
ort.env.wasm.numThreads = Math.min(4, globalThis.navigator?.hardwareConcurrency ?? 2);
const session = await ort.InferenceSession.create(new Uint8Array(model));
if (session.inputNames[0] !== 'input' || !session.outputNames.includes('output')) {
  console.error('FAIL unexpected model IO names', session.inputNames, session.outputNames);
  process.exit(1);
}
console.log('ok  session created, IO names as documented');

/* 3 — synthetic image: bright subject on dark background, 64x48 -> 1024^2 */
const SW = 64, SH = 48, S = 1024;
const rgba = new Uint8ClampedArray(SW * SH * 4);
for (let y = 0; y < SH; y++) {
  for (let x = 0; x < SW; x++) {
    const i = (y * SW + x) * 4;
    const inSubject = x > 18 && x < 46 && y > 10 && y < 38;
    rgba[i] = inSubject ? 210 : 24;
    rgba[i + 1] = inSubject ? 70 : 26;
    rgba[i + 2] = inSubject ? 50 : 30;
    rgba[i + 3] = 255;
  }
}
const data = new Float32Array(3 * S * S);
for (let y = 0; y < S; y++) {
  const sy = Math.min(SH - 1, Math.floor((y * SH) / S));
  for (let x = 0; x < S; x++) {
    const sx = Math.min(SW - 1, Math.floor((x * SW) / S));
    const si = (sy * SW + sx) * 4;
    const di = y * S + x;
    data[di] = rgba[si] / 255;
    data[S * S + di] = rgba[si + 1] / 255;
    data[2 * S * S + di] = rgba[si + 2] / 255;
  }
}
const out = await session.run({ input: new ort.Tensor('float32', data, [1, 3, S, S]) }, ['output']);
const mask = out.output.data;
let subjSum = 0, subjN = 0, bgSum = 0, bgN = 0;
for (let y = 0; y < S; y++) {
  for (let x = 0; x < S; x++) {
    const v = mask[y * S + x];
    // subject occupies x∈(18,46)/64, y∈(10,38)/48 of the frame
    const inSubj = x > S * 18 / SW && x < S * 46 / SW && y > S * 10 / SH && y < S * 38 / SH;
    if (inSubj) { subjSum += v; subjN++; } else { bgSum += v; bgN++; }
  }
}
const subjMean = subjSum / subjN, bgMean = bgSum / bgN;
console.log(`ok  inference ran: subject mean=${subjMean.toFixed(3)} background mean=${bgMean.toFixed(3)}`);
if (!(subjMean > 0.8 && bgMean < 0.2)) {
  console.error('FAIL mask not bimodal — model/runtime regression?');
  process.exit(1);
}
console.log('PASS smoke test');