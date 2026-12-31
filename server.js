/**
 * Tools AI — zero-dependency service server.
 *
 * Serves the static web app, the versioned model assets, and a small JSON/binary
 * API so tools can also run inference server-side (useful when the browser is
 * not cross-origin isolated and cannot run the threaded WASM runtime).
 *
 *   GET  /api/health              service + engine status
 *   GET  /api/tools               tool registry (server-side config)
 *   GET  /v1/isnet-small.onnx     3-part model assembled + sha256-verified
 *   GET  /v1/yunet.onnx, /v1/lpd_yunet.onnx  checksum-verified privacy detector models
 *   POST /api/infer/remove-bg     raw RGBA bytes -> uint16 saliency mask (see X-Mask-* headers)
 *   POST /api/infer/face-blur     raw RGBA or PNG -> bounded, blurred PNG with X-Blur-* counts
 *                                 also: image/png body, or JSON {"url": "https://…"}
 *   POST /api/infer/remove-bg/batch  JSON {"items":[{"url"|"png"}]} -> ZIP of cutouts
 *   POST /api/fetch-image         JSON {"url": "https://…"} -> image bytes (SSRF-guarded)
 *
 * Run: node server.js   (PORT / THREADS env optional)
 */
import http from 'node:http';
import https from 'node:https';
import { gzipSync } from 'node:zlib';
import { createReadStream, existsSync, readFileSync, statSync, writeFileSync, mkdirSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import os from 'node:os';
import zlib from 'node:zlib';
import dns from 'node:dns/promises';
import net from 'node:net';
import { fileURLToPath } from 'node:url';
import { makeZip, crc32 } from './public/js/zip.js';
import { tileStarts, tileWeight } from './tile-utils.js';
import { createInferenceAdmission } from './inference-admission.js';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(ROOT, 'public');
const V1_DIR = path.join(ROOT, 'v1');
const CACHE_DIR = path.join(ROOT, '.cache');
const pkg = JSON.parse(readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const VERSION = pkg.version;
const PORT = Number(process.env.PORT || 3000);
const HOST = '0.0.0.0';
const configuredInferTimeout = Number(process.env.TOOLS_AI_INFER_TIMEOUT_MS);
const INFER_TIMEOUT_MS = Number.isSafeInteger(configuredInferTimeout) && configuredInferTimeout >= 100 && configuredInferTimeout <= 1_800_000 ? configuredInferTimeout : 180_000;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.wasm': 'application/wasm',
  '.onnx': 'application/octet-stream',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.map': 'application/json; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
};

/* Plugin writes are disabled unless an operator key is configured, even on
   loopback: a reverse proxy may forward untrusted requests from that address. */
const ADMIN_KEY = process.env.TOOLS_AI_ADMIN_KEY || process.env.ADMIN_KEY || '';
function pluginWriteAllowed(req) {
  if (!ADMIN_KEY) return false;
  const header = String(req.headers['x-admin-key'] || '');
  const bearer = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  return header === ADMIN_KEY || bearer === ADMIN_KEY;
}

const stats = { startedAt: Date.now(), requests: 0, inferRequests: 0, inferMsTotal: 0, modelServed: 0, errors: 0, rateLimited: 0 };

/* ---- tiny in-memory rate limiter for mutating endpoints (no deps) ---- */
const RATE_LIMITS = {
  '/api/infer/remove-bg': { max: 30, windowMs: 60_000 },
  '/api/infer/upscale': { max: 30, windowMs: 60_000 },
  '/api/infer/face-blur': { max: 30, windowMs: 60_000 },
  '/api/infer/remove-bg/batch': { max: 6, windowMs: 60_000 },
  '/api/fetch-image': { max: 30, windowMs: 60_000 },
  '/api/plugins/register': { max: 10, windowMs: 60_000 },
};
const rateBuckets = new Map(); // key -> { count, resetAt }
function rateLimitHit(req, pathname) {
  const rule = RATE_LIMITS[pathname];
  if (!rule) return false;
  // Do not trust a client-supplied forwarding header without a trusted proxy policy.
  const ip = String(req.socket.remoteAddress || '');
  const key = ip + ' ' + pathname;
  const now = Date.now();
  const b = rateBuckets.get(key);
  if (!b || b.resetAt < now) {
    rateBuckets.set(key, { count: 1, resetAt: now + rule.windowMs });
    return false;
  }
  b.count += 1;
  if (b.count > rule.max) { stats.rateLimited += 1; return true; }
  return false;
}
setInterval(() => {
  const now = Date.now();
  for (const [k, v] of rateBuckets) if (v.resetAt < now) rateBuckets.delete(k);
}, 120_000).unref();


const manifest = JSON.parse(readFileSync(path.join(V1_DIR, 'manifest.json'), 'utf8'));

/* ------------------------------------------------------------------ headers */
function securityHeaders(res) {
  // Cross-origin isolation is required by the threaded WASM runtime in the browser.
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  res.setHeader('Cross-Origin-Embedder-Policy', 'require-corp');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self' blob:; connect-src 'self' blob:; " +
      "img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; font-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'"
  );
}

function sendJSON(res, code, obj) {
  const body = Buffer.from(JSON.stringify(obj, null, 1));
  securityHeaders(res);
  res.writeHead(code, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': body.length,
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

/* ------------------------------------------------------- model assembly */
let modelBuffer = null;
let modelMeta = null;
let upscaleBuffer = null;
let upscaleMeta = null;
let faceBuffer = null;
let faceMeta = null;
let plateBuffer = null;
let plateMeta = null;

async function getModel() {
  if (modelBuffer) return modelBuffer;
  const m = manifest.models['isnet-small'];
  mkdirSync(CACHE_DIR, { recursive: true });
  const diskPath = path.join(CACHE_DIR, 'isnet-small.onnx');
  if (existsSync(diskPath)) {
    const buf = await readFile(diskPath);
    const hash = crypto.createHash('sha256').update(buf).digest('hex');
    if (hash === m.sha256 && buf.length === m.size) {
      modelBuffer = buf;
      modelMeta = { source: 'disk-cache', bytes: buf.length, sha256: hash };
      return modelBuffer;
    }
  }
  const t0 = Date.now();
  const chunks = [];
  for (const part of m.parts) {
    chunks.push(await readFile(path.join(V1_DIR, part)));
  }
  modelBuffer = Buffer.concat(chunks);
  const hash = crypto.createHash('sha256').update(modelBuffer).digest('hex');
  if (hash !== m.sha256 || modelBuffer.length !== m.size) {
    modelBuffer = null;
    throw Object.assign(new Error('model checksum mismatch'), { code: 500 });
  }
  writeFileSync(diskPath, modelBuffer); // warm-start cache; safe because sha256 verified
  modelMeta = { source: 'assembled', bytes: modelBuffer.length, sha256: hash, ms: Date.now() - t0 };
  console.log(`[tools-ai] model assembled+verified in ${modelMeta.ms}ms (${modelBuffer.length} bytes)`);
  return modelBuffer;
}

/** Load the ESPCN x4 upscaler model (single ONNX file, no multipart assembly). */
async function getUpscaleModel() {
  if (upscaleBuffer) return upscaleBuffer;
  const m = manifest.models['espcn-x4'];
  const buf = await readFile(path.join(V1_DIR, m.file));
  const hash = crypto.createHash('sha256').update(buf).digest('hex');
  if (hash !== m.sha256 || buf.length !== m.size) {
    upscaleBuffer = null;
    throw Object.assign(new Error('upscale model checksum mismatch'), { code: 500 });
  }
  upscaleBuffer = buf;
  upscaleMeta = { source: 'file', bytes: buf.length, sha256: hash };
  console.log(`[tools-ai] upscale model loaded (${buf.length} bytes, sha256=${hash.slice(0,16)})`);
  return upscaleBuffer;
}

/** Load a checked-in privacy detector model and verify it before use. */
async function getPrivacyModel(id, label) {
  const meta = manifest.models[id];
  if (!meta || !meta.file || !Number.isInteger(meta.size) || !/^[a-f0-9]{64}$/.test(meta.sha256)) {
    throw Object.assign(new Error(`${label} model manifest is invalid`), { code: 500 });
  }
  const buf = await readFile(path.join(V1_DIR, meta.file));
  const hash = crypto.createHash('sha256').update(buf).digest('hex');
  if (hash !== meta.sha256 || buf.length !== meta.size) {
    throw Object.assign(new Error(`${label} model checksum mismatch`), { code: 500 });
  }
  return { buf, meta: { source: 'file', bytes: buf.length, sha256: hash } };
}

async function getFaceModel() {
  if (!faceBuffer) {
    const loaded = await getPrivacyModel('yunet', 'face');
    faceBuffer = loaded.buf;
    faceMeta = loaded.meta;
    console.log(`[tools-ai] face model loaded (${faceBuffer.length} bytes, sha256=${faceMeta.sha256.slice(0, 16)})`);
  }
  return faceBuffer;
}

async function getPlateModel() {
  if (!plateBuffer) {
    const loaded = await getPrivacyModel('lpd-yunet', 'plate');
    plateBuffer = loaded.buf;
    plateMeta = loaded.meta;
    console.log(`[tools-ai] plate model loaded (${plateBuffer.length} bytes, sha256=${plateMeta.sha256.slice(0, 16)})`);
  }
  return plateBuffer;
}

/* ------------------------------------------------------- ORT node engine */
let ortSessionPromise = null;
let ortUpscaleSessionPromise = null;
let ortFaceSessionPromise = null;
let ortPlateSessionPromise = null;
let engineInfo = { loaded: false };
let upscaleEngineInfo = { loaded: false };
let faceEngineInfo = { loaded: false };
let plateEngineInfo = { loaded: false };

async function getEngine() {
  if (!ortSessionPromise) {
    ortSessionPromise = (async () => {
      const t0 = Date.now();
      const ort = await import('./vendor/ort.node.min.mjs');
      const threads = Number(process.env.THREADS || Math.min(4, os.cpus().length));
      ort.env.wasm.wasmPaths = V1_DIR + path.sep;
      ort.env.wasm.numThreads = Math.max(1, threads);
      const bytes = await getModel();
      const session = await ort.InferenceSession.create(new Uint8Array(bytes));
      engineInfo = {
        loaded: true,
        ort: '1.31.1',
        backend: 'wasm',
        threads: Math.max(1, threads),
        inputNames: session.inputNames,
        outputNames: session.outputNames.slice(0, 2),
        loadMs: Date.now() - t0,
      };
      console.log(`[tools-ai] ORT engine ready in ${engineInfo.loadMs}ms (threads=${engineInfo.threads})`);
      return { ort, session };
    })().catch((err) => {
      ortSessionPromise = null; // allow retry
      throw err;
    });
  }
  return ortSessionPromise;
}

async function getUpscaleEngine() {
  if (!ortUpscaleSessionPromise) {
    ortUpscaleSessionPromise = (async () => {
      const t0 = Date.now();
      const ort = await import('./vendor/ort.node.min.mjs');
      const threads = Number(process.env.THREADS || Math.min(4, os.cpus().length));
      ort.env.wasm.wasmPaths = V1_DIR + path.sep;
      ort.env.wasm.numThreads = Math.max(1, threads);
      const bytes = await getUpscaleModel();
      const session = await ort.InferenceSession.create(new Uint8Array(bytes));
      upscaleEngineInfo = {
        loaded: true,
        ort: '1.31.1',
        backend: 'wasm',
        threads: Math.max(1, threads),
        inputNames: session.inputNames,
        outputNames: session.outputNames,
        loadMs: Date.now() - t0,
      };
      console.log(`[tools-ai] upscale ORT engine ready in ${upscaleEngineInfo.loadMs}ms (threads=${upscaleEngineInfo.threads})`);
      return { ort, session };
    })().catch((err) => {
      ortUpscaleSessionPromise = null; // allow retry
      throw err;
    });
  }
  return ortUpscaleSessionPromise;
}

async function getPrivacyEngine(kind) {
  const isFace = kind === 'face';
  const promise = isFace ? ortFaceSessionPromise : ortPlateSessionPromise;
  if (promise) return promise;
  const next = (async () => {
    const t0 = Date.now();
    const ort = await import('./vendor/ort.node.min.mjs');
    const threads = Number(process.env.THREADS || Math.min(4, os.cpus().length));
    ort.env.wasm.wasmPaths = V1_DIR + path.sep;
    ort.env.wasm.numThreads = Math.max(1, threads);
    const bytes = await (isFace ? getFaceModel() : getPlateModel());
    const session = await ort.InferenceSession.create(new Uint8Array(bytes));
    const info = {
      loaded: true,
      ort: '1.31.1',
      backend: 'wasm',
      threads: Math.max(1, threads),
      inputNames: session.inputNames,
      outputNames: session.outputNames,
      loadMs: Date.now() - t0,
    };
    if (isFace) faceEngineInfo = info; else plateEngineInfo = info;
    console.log(`[tools-ai] ${kind} ORT engine ready in ${info.loadMs}ms (threads=${info.threads})`);
    return { ort, session };
  })().catch((err) => {
    if (isFace) ortFaceSessionPromise = null; else ortPlateSessionPromise = null;
    throw err;
  });
  if (isFace) ortFaceSessionPromise = next; else ortPlateSessionPromise = next;
  return next;
}

/* serialize inferences so concurrent requests cannot OOM the WASM heap */
let inferQueue = Promise.resolve();
function queueInfer(fn) {
  const run = inferQueue.then(fn, fn);
  inferQueue = run.then(() => undefined, () => undefined);
  return run;
}

/* Module-level error helper (used by plugin SDK which runs at module scope) */
const pluginError = (m, code = 400) => Object.assign(new Error(m), { code });

/* ------------------------------------------------------- plugin SDK */
/** Third-party tool registry. Plugins appear alongside built-in tools
 * in /api/tools and can be executed via /api/infer/plugin/<id>.
 * All plugin tools run on the same verified ISNet-small runtime.
 */
const PLUGINS_FILE = path.join(CACHE_DIR, 'plugins.json');
const plugins = new Map(); // id -> { definition, registeredAt }
/* Load registrations written by an earlier run. */
try {
  if (existsSync(PLUGINS_FILE)) {
    for (const p of JSON.parse(readFileSync(PLUGINS_FILE, 'utf8'))) plugins.set(p.id, p);
    console.log(`[tools-ai] restored ${plugins.size} plugin registration(s)`);
  }
} catch (err) {
  console.warn('[tools-ai] could not restore plugins:', err.message);
}
function savePlugins() {
  try {
    mkdirSync(CACHE_DIR, { recursive: true });
    writeFileSync(PLUGINS_FILE, JSON.stringify(Array.from(plugins.values()), null, 1));
  } catch (err) {
    console.warn('[tools-ai] could not persist plugins:', err.message);
  }
}

/** Validate and register a plugin tool definition.
 * Returns the normalized tool object or throws a 400 error.
 */
function registerPlugin(def) {
  const errors = [];
  if (!def || typeof def !== 'object') throw pluginError('plugin definition must be a JSON object', 400);
  if (!def.id || typeof def.id !== 'string' || !/^[a-z0-9-]+$/.test(def.id)) {
    errors.push('id must be lowercase alphanumeric with hyphens');
  }
  if (!def.name || typeof def.name !== 'string' || def.name.length > 60) {
    errors.push('name is required (max 60 chars)');
  }
  if (!def.model || def.model !== 'isnet-small') {
    errors.push('model must be "isnet-small" (only verified runtime supported)');
  }
  if (def.settings !== undefined && !Array.isArray(def.settings)) errors.push('settings must be an array');
  if (def.tags !== undefined && !Array.isArray(def.tags)) errors.push('tags must be an array');
  if (errors.length) throw pluginError(errors.join('; '), 400);

  const plugin = {
    id: def.id,
    name: def.name,
    nameBn: def.nameBn || '',
    description: def.description || '',
    descriptionBn: def.descriptionBn || '',
    model: 'isnet-small',
    tags: def.tags || ['image'],
    settings: Array.isArray(def.settings) ? def.settings : [],
    presets: Array.isArray(def.presets) ? def.presets : [],
    status: 'available',
    icon: def.icon || '🧩',
    page: `/tools/plugin-${def.id}`,
    plugin: true,
    registeredAt: new Date().toISOString(),
  };
  plugins.set(def.id, plugin);
  savePlugins();
  console.log(`[tools-ai] plugin registered: ${def.id}`);
  return plugin;
}

/** Run inference for a plugin tool. Uses the same ISNet pipeline as
 * remove-bg, with the plugin's own settings for compositing.
 */
async function runPluginInfer(pluginId, rgba, w, h, signal) {
  const plugin = plugins.get(pluginId);
  if (!plugin) throw pluginError(`unknown plugin: ${pluginId}`, 404);
  const f32 = w * h > DIRECT_LIMIT ? await tileInfer(rgba, w, h, { signal }) : await runMask(rgba, w, h, signal);
  return { f32, w, h, plugin };
}

/* RGBA (w*h*4) -> NCHW float32 1024x1024, bilinear, [0,1] */
function rgbaToInput(rgba, w, h) {
  const S = 1024;
  const data = new Float32Array(3 * S * S);
  for (let y = 0; y < S; y++) {
    const sy = Math.min(h - 1, Math.max(0, ((y + 0.5) * h) / S - 0.5));
    const y0 = Math.floor(sy);
    const y1 = Math.min(h - 1, y0 + 1);
    const fy = sy - y0;
    for (let x = 0; x < S; x++) {
      const sx = Math.min(w - 1, Math.max(0, ((x + 0.5) * w) / S - 0.5));
      const x0 = Math.floor(sx);
      const x1 = Math.min(w - 1, x0 + 1);
      const fx = sx - x0;
      const i00 = (y0 * w + x0) * 4;
      const i10 = (y0 * w + x1) * 4;
      const i01 = (y1 * w + x0) * 4;
      const i11 = (y1 * w + x1) * 4;
      const di = y * S + x;
      for (let c = 0; c < 3; c++) {
        const a = rgba[i00 + c] * (1 - fx) + rgba[i10 + c] * fx;
        const b = rgba[i01 + c] * (1 - fx) + rgba[i11 + c] * fx;
        const v = (a * (1 - fy) + b * fy) / 255;
        data[c * S * S + di] = v;
      }
    }
  }
  return data;
}

/** Convert RGBA pixels to the BGR, 0..255 planar input expected by YuNet. */
function rgbaToBgrInput(rgba, w, h, targetW, targetH, fit) {
  const data = new Float32Array(3 * targetW * targetH);
  const scale = fit ? Math.min(1, targetW / w, targetH / h) : 1;
  const drawW = fit ? Math.max(1, Math.round(w * scale)) : targetW;
  const drawH = fit ? Math.max(1, Math.round(h * scale)) : targetH;
  for (let y = 0; y < drawH; y++) {
    const sy = Math.min(h - 1, Math.max(0, ((y + 0.5) * h) / drawH - 0.5));
    const y0 = Math.floor(sy);
    const y1 = Math.min(h - 1, y0 + 1);
    const fy = sy - y0;
    for (let x = 0; x < drawW; x++) {
      const sx = Math.min(w - 1, Math.max(0, ((x + 0.5) * w) / drawW - 0.5));
      const x0 = Math.floor(sx);
      const x1 = Math.min(w - 1, x0 + 1);
      const fx = sx - x0;
      const i00 = (y0 * w + x0) * 4;
      const i10 = (y0 * w + x1) * 4;
      const i01 = (y1 * w + x0) * 4;
      const i11 = (y1 * w + x1) * 4;
      const di = y * targetW + x;
      const r = ((rgba[i00] * (1 - fx) + rgba[i10] * fx) * (1 - fy)) + ((rgba[i01] * (1 - fx) + rgba[i11] * fx) * fy);
      const g = ((rgba[i00 + 1] * (1 - fx) + rgba[i10 + 1] * fx) * (1 - fy)) + ((rgba[i01 + 1] * (1 - fx) + rgba[i11 + 1] * fx) * fy);
      const b = ((rgba[i00 + 2] * (1 - fx) + rgba[i10 + 2] * fx) * (1 - fy)) + ((rgba[i01 + 2] * (1 - fx) + rgba[i11 + 2] * fx) * fy);
      data[di] = b;
      data[targetW * targetH + di] = g;
      data[2 * targetW * targetH + di] = r;
    }
  }
  return { data, scale, drawW, drawH };
}

function clamp01(value) {
  return Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : 0;
}

function regionIoU(a, b) {
  const x1 = Math.max(a.x, b.x);
  const y1 = Math.max(a.y, b.y);
  const x2 = Math.min(a.x + a.w, b.x + b.w);
  const y2 = Math.min(a.y + a.h, b.y + b.h);
  const intersection = Math.max(0, x2 - x1) * Math.max(0, y2 - y1);
  const union = a.w * a.h + b.w * b.h - intersection;
  return union > 0 ? intersection / union : 0;
}

function suppressRegions(regions, threshold, limit = 100) {
  const order = regions.map((_, index) => index).sort((a, b) => regions[b].score - regions[a].score);
  const kept = [];
  for (const index of order) {
    if (kept.some(other => regionIoU(regions[index], regions[other]) > threshold)) continue;
    kept.push(index);
    if (kept.length >= limit) break;
  }
  return kept.map(index => regions[index]);
}

function faceRegionsFromOutputs(outputs, inputW, inputH, drawW, drawH, scale, threshold = 0.6) {
  const regions = [];
  for (const stride of [8, 16, 32]) {
    const cols = inputW / stride;
    const rows = inputH / stride;
    const cls = outputs[`cls_${stride}`]?.data;
    const obj = outputs[`obj_${stride}`]?.data;
    const bbox = outputs[`bbox_${stride}`]?.data;
    if (!cls || !obj || !bbox) continue;
    for (let index = 0; index < rows * cols; index++) {
      const score = Math.sqrt(clamp01(cls[index]) * clamp01(obj[index]));
      if (score < threshold) continue;
      const col = index % cols;
      const row = Math.floor(index / cols);
      const cx = (col + bbox[index * 4]) * stride;
      const cy = (row + bbox[index * 4 + 1]) * stride;
      const bw = Math.exp(bbox[index * 4 + 2]) * stride;
      const bh = Math.exp(bbox[index * 4 + 3]) * stride;
      const x1 = Math.max(0, Math.min(drawW, cx - bw / 2));
      const y1 = Math.max(0, Math.min(drawH, cy - bh / 2));
      const x2 = Math.max(0, Math.min(drawW, cx + bw / 2));
      const y2 = Math.max(0, Math.min(drawH, cy + bh / 2));
      if (x2 - x1 <= 2 || y2 - y1 <= 2) continue;
      regions.push({ type: 'face', x: x1 / scale, y: y1 / scale, w: (x2 - x1) / scale, h: (y2 - y1) / scale, score });
    }
  }
  return suppressRegions(regions, 0.3);
}

const platePriors = (() => {
  const width = 320;
  const height = 240;
  const minSizes = [[10, 16, 24], [32, 48], [64, 96], [128, 192, 256]];
  const steps = [8, 16, 32, 64];
  const featureMaps = [[30, 40], [15, 20], [7, 10], [3, 5]];
  const priors = [];
  for (let k = 0; k < featureMaps.length; k++) {
    const [rows, cols] = featureMaps[k];
    for (let row = 0; row < rows; row++) {
      for (let col = 0; col < cols; col++) {
        for (const minSize of minSizes[k]) {
          priors.push({
            cx: (col + 0.5) * steps[k] / width,
            cy: (row + 0.5) * steps[k] / height,
            sx: minSize / width,
            sy: minSize / height,
          });
        }
      }
    }
  }
  return priors;
})();

function plateRegionsFromOutputs(outputs, originalW, originalH, threshold = 0.8) {
  const loc = outputs.loc?.data;
  const conf = outputs.conf?.data;
  const iou = outputs.iou?.data;
  if (!loc || !conf || !iou || loc.length < platePriors.length * 14) return [];
  const regions = [];
  for (let index = 0; index < platePriors.length; index++) {
    const score = Math.sqrt(clamp01(conf[index * 2 + 1]) * clamp01(iou[index]));
    if (score < threshold) continue;
    const prior = platePriors[index];
    const base = index * 14;
    const points = [];
    for (const offset of [4, 6, 10, 12]) {
      points.push({
        x: (prior.cx + loc[base + offset] * 0.1 * prior.sx) * originalW,
        y: (prior.cy + loc[base + offset + 1] * 0.1 * prior.sy) * originalH,
      });
    }
    const xs = points.map(point => point.x);
    const ys = points.map(point => point.y);
    const x = Math.max(0, Math.min(originalW, Math.min(...xs)));
    const y = Math.max(0, Math.min(originalH, Math.min(...ys)));
    const x2 = Math.max(0, Math.min(originalW, Math.max(...xs)));
    const y2 = Math.max(0, Math.min(originalH, Math.max(...ys)));
    if (x2 - x <= 2 || y2 - y <= 2) continue;
    regions.push({ type: 'plate', x, y, w: x2 - x, h: y2 - y, score });
  }
  return suppressRegions(regions, 0.3, 750);
}

/** Plan a bounded overlapping grid so small plates are not resized below detector scale. */
function plateTilePlan(w, h) {
  const columns = Math.min(4, Math.max(1, Math.ceil(w / 640)));
  const rows = Math.min(4, Math.max(1, Math.ceil(h / 480)));
  const baseW = Math.ceil(w / columns);
  const baseH = Math.ceil(h / rows);
  const overlapX = Math.max(8, Math.round(baseW * 0.2));
  const overlapY = Math.max(8, Math.round(baseH * 0.2));
  const tiles = [];
  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < columns; column++) {
      const x = Math.max(0, column * baseW - (column ? overlapX : 0));
      const y = Math.max(0, row * baseH - (row ? overlapY : 0));
      const x2 = Math.min(w, (column + 1) * baseW + (column + 1 < columns ? overlapX : 0));
      const y2 = Math.min(h, (row + 1) * baseH + (row + 1 < rows ? overlapY : 0));
      tiles.push({ x, y, w: x2 - x, h: y2 - y });
    }
  }
  return tiles;
}

function cropRGBA(rgba, w, h, tile) {
  const output = Buffer.alloc(tile.w * tile.h * 4);
  for (let row = 0; row < tile.h; row++) {
    const sourceStart = ((tile.y + row) * w + tile.x) * 4;
    const targetStart = row * tile.w * 4;
    rgba.copy(output, targetStart, sourceStart, sourceStart + tile.w * 4);
  }
  return output;
}

async function runPrivacyDetector(kind, rgba, w, h, threshold, signal) {
  return queueInfer(async () => {
    signal?.throwIfAborted();
    const { ort, session } = await getPrivacyEngine(kind);
    signal?.throwIfAborted();
    if (kind === 'face') {
      const input = rgbaToBgrInput(rgba, w, h, 640, 640, true);
      const tensor = new ort.Tensor('float32', input.data, [1, 3, 640, 640]);
      try {
        const output = await session.run({ input: tensor });
        signal?.throwIfAborted();
        return faceRegionsFromOutputs(output, 640, 640, input.drawW, input.drawH, input.scale, threshold);
      } finally {
        tensor.dispose?.();
      }
    }

    const regions = [];
    for (const tile of plateTilePlan(w, h)) {
      signal?.throwIfAborted();
      const tileRGBA = cropRGBA(rgba, w, h, tile);
      const input = rgbaToBgrInput(tileRGBA, tile.w, tile.h, 320, 240, false);
      const tensor = new ort.Tensor('float32', input.data, [1, 3, 240, 320]);
      try {
        const output = await session.run({ input: tensor });
        for (const region of plateRegionsFromOutputs(output, tile.w, tile.h, threshold)) {
          regions.push({ ...region, x: region.x + tile.x, y: region.y + tile.y });
        }
      } finally {
        tensor.dispose?.();
      }
    }
    return suppressRegions(regions, 0.3, 750);
  });
}

/** Detect privacy regions using the checked-in YuNet face and plate models. */
async function detectPrivacyRegions(rgba, w, h, settings, signal) {
  const regions = [];
  if (settings.faces) regions.push(...await runPrivacyDetector('face', rgba, w, h, settings.faceThreshold, signal));
  if (settings.plates) regions.push(...await runPrivacyDetector('plate', rgba, w, h, settings.plateThreshold, signal));
  return regions;
}

/** Blur each detector rectangle with a separable box blur while preserving alpha. */
function blurPrivacyRegions(rgba, w, h, regions, strength) {
  const output = Buffer.from(rgba);
  const radius = Math.max(2, Math.min(48, Math.round(strength * 0.65)));
  for (const region of regions) {
    const marginX = Math.round(region.w * (region.type === 'face' ? 0.14 : 0.08));
    const marginY = Math.round(region.h * (region.type === 'face' ? 0.16 : 0.12));
    const x0 = Math.max(0, Math.floor(region.x - marginX));
    const y0 = Math.max(0, Math.floor(region.y - marginY));
    const x1 = Math.min(w, Math.ceil(region.x + region.w + marginX));
    const y1 = Math.min(h, Math.ceil(region.y + region.h + marginY));
    if (x1 - x0 < 2 || y1 - y0 < 2) continue;
    const rw = x1 - x0;
    const rh = y1 - y0;
    const source = Buffer.from(output);
    const horizontal = new Uint8Array(rw * rh * 4);
    const vertical = new Uint8Array(rw * rh * 4);
    for (let y = y0; y < y1; y++) {
      const sums = [0, 0, 0, 0];
      for (let x = x0 - radius; x <= x0 + radius; x++) {
        const sx = Math.max(x0, Math.min(x1 - 1, x));
        const index = (y * w + sx) * 4;
        for (let c = 0; c < 4; c++) sums[c] += source[index + c];
      }
      for (let x = x0; x < x1; x++) {
        const di = ((y - y0) * rw + x - x0) * 4;
        for (let c = 0; c < 4; c++) horizontal[di + c] = Math.round(sums[c] / (radius * 2 + 1));
        const removeX = Math.max(x0, Math.min(x1 - 1, x - radius));
        const addX = Math.max(x0, Math.min(x1 - 1, x + radius + 1));
        const removeIndex = (y * w + removeX) * 4;
        const addIndex = (y * w + addX) * 4;
        for (let c = 0; c < 4; c++) sums[c] += source[addIndex + c] - source[removeIndex + c];
      }
    }
    for (let x = x0; x < x1; x++) {
      const sums = [0, 0, 0, 0];
      for (let y = y0 - radius; y <= y0 + radius; y++) {
        const sy = Math.max(y0, Math.min(y1 - 1, y));
        const index = ((sy - y0) * rw + x - x0) * 4;
        for (let c = 0; c < 4; c++) sums[c] += horizontal[index + c];
      }
      for (let y = y0; y < y1; y++) {
        const di = ((y - y0) * rw + x - x0) * 4;
        const outIndex = (y * w + x) * 4;
        for (let c = 0; c < 4; c++) vertical[di + c] = Math.round(sums[c] / (radius * 2 + 1));
        for (let c = 0; c < 3; c++) output[outIndex + c] = vertical[di + c];
        // Privacy blur must not change transparency semantics. Blur colour only;
        // restore the exact source alpha for every affected pixel.
        output[outIndex + 3] = rgba[outIndex + 3];
        const removeY = Math.max(y0, Math.min(y1 - 1, y - radius));
        const addY = Math.max(y0, Math.min(y1 - 1, y + radius + 1));
        const removeIndex = ((removeY - y0) * rw + x - x0) * 4;
        const addIndex = ((addY - y0) * rw + x - x0) * 4;
        for (let c = 0; c < 4; c++) sums[c] += horizontal[addIndex + c] - horizontal[removeIndex + c];
      }
    }
  }
  return output;
}

/* ------------------------------------------------------- pure-JS PNG decode */
/** Decode 8/16-bit, non-interlaced PNG (color types 0/2/3/6) to RGBA8. */
function decodePNG(buf) {
  const bad = (m) => Object.assign(new Error(m), { code: 400 });
  if (buf.length < 8 || !buf.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) throw bad('not a PNG');
  let off = 8;
  let ihdr = null;
  let plte = null;
  let trns = null;
  const idat = [];
  let ended = false;
  while (off + 12 <= buf.length) {
    const len = buf.readUInt32BE(off);
    if (len > buf.length - off - 12) throw bad('PNG chunk truncated');
    const type = buf.toString('ascii', off + 4, off + 8);
    const data = buf.subarray(off + 8, off + 8 + len);
    if (type === 'IHDR') {
      if (ihdr || off !== 8 || len !== 13 || data[10] !== 0 || data[11] !== 0) throw bad('invalid PNG IHDR');
      ihdr = { w: data.readUInt32BE(0), h: data.readUInt32BE(4), depth: data[8], ct: data[9], interlace: data[12] };
    } else if (type === 'PLTE') plte = Buffer.from(data);
    else if (type === 'tRNS') trns = Buffer.from(data);
    else if (type === 'IDAT') idat.push(Buffer.from(data));
    else if (type === 'IEND') { if (len !== 0) throw bad('invalid PNG IEND'); ended = true; break; }
    off += 12 + len;
  }
  if (!ihdr) throw bad('PNG missing IHDR');
  if (!idat.length || !ended) throw bad('PNG missing image data or IEND');
  const { w, h, depth, ct, interlace } = ihdr;
  if (interlace) throw bad('interlaced PNG not supported');
  const channels = { 0: 1, 2: 3, 3: 1, 6: 4 }[ct];
  if (!channels) throw bad('PNG color type ' + ct + ' not supported');
  const validDepths = { 0: [1, 2, 4, 8, 16], 2: [8, 16], 3: [1, 2, 4, 8], 6: [8, 16] };
  if (!validDepths[ct].includes(depth)) throw bad('PNG bit depth ' + depth + ' not supported for color type ' + ct);
  if (trns && ((ct === 0 && trns.length !== 2) || (ct === 2 && trns.length !== 6) || ct === 6)) throw bad('invalid PNG transparency');
  if (!w || !h || w * h > ABSOLUTE_LIMIT) throw bad('PNG dimensions too large');

  const rowBytes = Math.ceil((w * channels * depth) / 8); // packed scanline bytes
  const bpp = Math.max(1, Math.floor((channels * depth) / 8)); // filter unit in bytes
  const expectedBytes = h * (rowBytes + 1);
  let raw;
  try {
    // Dimensions bound the inflated data; a malicious tiny PNG must not inflate without limit.
    raw = zlib.inflateSync(Buffer.concat(idat), { maxOutputLength: expectedBytes });
  } catch { throw bad('invalid or oversized PNG image data'); }
  if (raw.length !== expectedBytes) throw bad('PNG data truncated');

  // unfilter scanlines (operates on the packed byte stream, per PNG spec)
  const unf = Buffer.alloc(h * rowBytes);
  let prev = Buffer.alloc(rowBytes);
  for (let y = 0; y < h; y++) {
    const base = y * (rowBytes + 1);
    const filter = raw[base];
    const line = raw.subarray(base + 1, base + 1 + rowBytes);
    const cur = unf.subarray(y * rowBytes, (y + 1) * rowBytes);
    for (let x = 0; x < rowBytes; x++) {
      const a = x >= bpp ? cur[x - bpp] : 0;
      const b = prev[x];
      const c = x >= bpp ? prev[x - bpp] : 0;
      let v = line[x];
      if (filter === 1) v = (v + a) & 255;
      else if (filter === 2) v = (v + b) & 255;
      else if (filter === 3) v = (v + ((a + b) >> 1)) & 255;
      else if (filter === 4) {
        const p = a + b - c;
        const pa = Math.abs(p - a);
        const pb = Math.abs(p - b);
        const pc = Math.abs(p - c);
        v = (v + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c)) & 255;
      } else if (filter !== 0) throw bad('PNG filter ' + filter);
      cur[x] = v;
    }
    prev = Buffer.from(cur);
  }

  // Read samples with per-row packing; 16-bit values are reduced using the high byte.
  const sample = (x, y, ch) => {
    const row = y * rowBytes;
    const index = x * channels + ch;
    if (depth === 16) return unf.readUInt16BE(row + index * 2);
    if (depth === 8) return unf[row + index];
    const bit = index * depth;
    return (unf[row + (bit >> 3)] >> (8 - depth - (bit & 7))) & ((1 << depth) - 1);
  };
  const toByte = value => depth === 16 ? value >>> 8 : depth === 8 ? value : Math.round(value * 255 / ((1 << depth) - 1));

  // expand to RGBA8, respecting grayscale/RGB/palette transparency
  const rgba = Buffer.alloc(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const di = (y * w + x) * 4;
    if (ct === 0) {
      const value = sample(x, y, 0);
      rgba[di] = rgba[di + 1] = rgba[di + 2] = toByte(value);
      rgba[di + 3] = trns && value === trns.readUInt16BE(0) ? 0 : 255;
    } else if (ct === 2 || ct === 6) {
      const r = sample(x, y, 0), g = sample(x, y, 1), b = sample(x, y, 2);
      rgba[di] = toByte(r); rgba[di + 1] = toByte(g); rgba[di + 2] = toByte(b);
      rgba[di + 3] = ct === 6 ? toByte(sample(x, y, 3))
        : trns && r === trns.readUInt16BE(0) && g === trns.readUInt16BE(2) && b === trns.readUInt16BE(4) ? 0 : 255;
    } else {
      const idx = sample(x, y, 0);
      if (!plte || idx * 3 + 2 >= plte.length) throw bad('PNG palette mismatch');
      rgba[di] = plte[idx * 3];
      rgba[di + 1] = plte[idx * 3 + 1];
      rgba[di + 2] = plte[idx * 3 + 2];
      rgba[di + 3] = trns && idx < trns.length ? trns[idx] : 255;
    }
  }
  return { w, h, rgba };
}

/* ------------------------------------------------------- pure-JS JPEG decode */
/** Zigzag scan order: ZIGZAG[k] = raster index of the k-th coefficient. */
const ZIGZAG = [
  0, 1, 8, 16, 9, 2, 3, 10, 17, 24, 32, 25, 18, 11, 4, 5, 12, 19, 26, 33, 40, 48, 41, 34, 27, 20, 13, 6, 7, 14, 21, 28,
  35, 42, 49, 56, 57, 50, 43, 36, 29, 22, 15, 23, 30, 37, 44, 51, 58, 59, 52, 45, 38, 31, 39, 46, 53, 60, 61, 54, 47, 55, 62, 63,
];

/** Decode baseline & progressive JPEG (8-bit, 1 or 3 components, any sampling) to RGBA8. */
function decodeJPEG(buf) {
  const bad = (m) => Object.assign(new Error(m), { code: 400 });
  if (buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8) throw bad('not a JPEG');

  /* entropy bit reader: handles 0xFF00 stuffing, fill bytes, restart markers */
  function makeReader(start) {
    let pos = start;
    let acc = 0;
    let nbits = 0;
    let marker = 0; // 0xD0-0xD7 restart, or other end-of-scan marker byte
    function loadByte() {
      if (pos >= buf.length) return 0xff; // EOF: pad with 1 bits
      const b = buf[pos];
      if (b !== 0xff) { pos++; return b; }
      const nb = pos + 1 < buf.length ? buf[pos + 1] : 0xff;
      if (nb === 0x00) { pos += 2; return 0xff; } // stuffed byte: 0xFF 0x00 -> 0xFF
      if (nb === 0xff) { pos += 2; return 0xff; } // fill byte 0xFF 0xFF: skip both, return one 0xFF
      // Unstuffed 0xFF in scan data: some encoders emit 0xFF XX without stuffing.
      // Treat as stuffed data (skip XX, return 0xFF) rather than a marker, so the
      // bit stream continues correctly. Real markers are handled by the caller.
      pos += 2;
      return 0xff;
    }
    function fill() {
      while (nbits <= 24) {
        const b = loadByte();
        if (b < 0) return;
        acc = (acc << 8) | b;
        nbits += 8;
      }
    }
    return {
      get marker() { return marker; },
      get pos() { return pos; },
      get nbits() { return nbits; },
      bits(n) {
        if (n === 0) return 0;
        if (nbits < n) fill();
        if (nbits < n) { // marker / EOF reached: pad with 1 bits (JPEG convention)
          acc = (acc << (n - nbits)) | ((1 << (n - nbits)) - 1);
          nbits = n;
        }
        const v = (acc >>> (nbits - n)) & ((1 << n) - 1);
        nbits -= n;
        acc &= nbits ? (1 << nbits) - 1 : 0;
        return v;
      },
      restart() {
        nbits = 0; // drop encoder's 1-bit padding to the byte boundary
        acc = 0;
        // Advance to the restart marker (0xFFD0-0xFFD7), skipping any stuffed 0xFF00 bytes
        while (pos + 1 < buf.length) {
          if (buf[pos] === 0xff && buf[pos + 1] >= 0xd0 && buf[pos + 1] <= 0xd7) {
            marker = buf[pos + 1];
            pos += 2;
            break;
          }
          pos++;
        }
        if (!(marker >= 0xd0 && marker <= 0xd7)) throw bad('expected restart marker in JPEG');
        marker = 0;
      },
    };
  }

  function buildHuff(counts, symbols) {
    const map = new Map();
    let code = 0;
    let k = 0;
    for (let len = 1; len <= 16; len++) {
      for (let i = 0; i < counts[len - 1]; i++) {
        map.set((len << 16) | code, symbols[k++]);
        code++;
      }
      code <<= 1;
    }
    return map;
  }
  function decodeSym(reader, map) {
    let code = 0;
    for (let len = 1; len <= 16; len++) {
      code = (code << 1) | reader.bits(1);
      const s = map.get((len << 16) | code);
      if (s !== undefined) return s;
    }
    // Lenient: treat undecodable as EOB r=0 instead of throwing
    return 0;
  }
  function receiveExtend(reader, s) {
    if (s === 0) return 0;
    const u = reader.bits(s);
    return u < (1 << (s - 1)) ? u - ((1 << s) - 1) : u;
  }

  const qt = []; // quantization tables, raster order
  const dcTabs = [];
  const acTabs = [];
  let restartInterval = 0;
  let sof = null;
  let adobe = -1;
  let scansDone = 0;
  let maxH = 1, maxV = 1, mcusX = 1, mcusY = 1; // set when SOF is parsed

  /* ---- scan decoding (baseline interleaved + progressive single-component) ---- */
    function decodeScan(reader, header) {
    const { comps, ss, se, ah, al } = header;
    const blk = new Int16Array(64);
    // Progressive single-component scans are DC-only (se=0) or AC-only (ss>0).
    // A 1-component scan with ss=0,se=63 is a baseline interleaved scan (grayscale).
    if (comps.length === 1 && !(ss === 0 && se === 63)) {
      const c = sof.comps.find((x) => x.id === comps[0].cs);
      if (!c) throw bad('JPEG scan references unknown component');
      const dcTab = dcTabs[comps[0].td];
      const acTab = se > 0 ? acTabs[comps[0].ta] : null; // AC table only needed for AC scans
      if (!dcTab) throw bad('JPEG missing Huffman table');
      if (se > 0 && !acTab) throw bad('JPEG missing Huffman table');
      if (ss === 0 && ah === 0) c.dcPred = 0;
      const totalBlocks = c.blocksX * c.blocksY;
      let eobrun = 0;
      for (let b = 0; b < totalBlocks; b++) {
        const base = b * 64;
        if (ss === 0) {
          if (ah === 0) {
            const s = decodeSym(reader, dcTab);
            c.dcPred += receiveExtend(reader, s);
            c.coef[base] = c.dcPred >> al; // store quantized >> al (arithmetic shift preserves sign)
          } else {
            // DC refinement: shift left and add 1 refinement bit
            c.coef[base] = (c.coef[base] << 1) | reader.bits(1);
          }
        } else if (ah === 0) {
          // AC first scan
          if (eobrun > 0) {
            eobrun--;
          } else {
            let k = ss;
            while (k <= se) {
              const rs = decodeSym(reader, acTab);
              const r = rs >> 4;
              const s = rs & 15;
              if (s === 0) {
                if (r < 15) { // EOB run
                  eobrun = (1 << r) + (r ? reader.bits(r) : 0);
                  eobrun--; // current block is part of the run
                  break;
                }
                k += 16; // ZRL
              } else {
                k += r;
                if (k > se) throw bad('corrupt JPEG AC data');
                c.coef[base + ZIGZAG[k]] = receiveExtend(reader, s) >> al;
                k++;
              }
            }
          }
        } else {
          // AC refinement scan: coef holds mag >> al from the first scan.
          // Per the JPEG spec: at each position from ss to se, if the coefficient
          // is already nonzero (from a previous scan), refine it with 1 bit.
          // If it is zero, decode a Huffman symbol for a run of zeros followed
          // by a new coefficient (or EOB/ZRL).
          // An EOB run means no more coefficient data for the rest of this block
          // and the next N blocks — skip those blocks entirely (no refinement bits).
          let k = ss;
          if (eobrun > 0) {
            eobrun--;
          } else {
            while (k <= se) {
              const v0 = c.coef[base + ZIGZAG[k]];
              if (v0 !== 0) {
                // Existing nonzero coefficient: refine with 1 bit
                c.coef[base + ZIGZAG[k]] = (v0 << 1) | reader.bits(1);
                k++;
              } else {
                // Zero coefficient: decode Huffman symbol for the run
                const rs = decodeSym(reader, acTab);
                const r = rs >> 4;
                const s = rs & 15;
                if (s === 0) {
                  if (r < 15) { // EOB run
                    eobrun = (1 << r) + (r ? reader.bits(r) : 0);
                    eobrun--; // current block is part of the run
                    break; // skip remaining positions in this block
                  }
                  // ZRL: 16 zero positions, refining any nonzeros along the way
                  let z = 16;
                  while (z > 0 && k <= se) {
                    const v = c.coef[base + ZIGZAG[k]];
                    if (v !== 0) { c.coef[base + ZIGZAG[k]] = (v << 1) | reader.bits(1); k++; }
                    else { z--; k++; if (z === 0) break; }
                  }
                } else {
                  // s > 0: r zeros starting at position k, then new coefficient at position k+r
                  // Refine any nonzero coefficients encountered while skipping zeros.
                  let skipped = 0;
                  while (skipped < r) {
                    if (k > se) break; // end of scan range: treat as EOB
                    const v = c.coef[base + ZIGZAG[k]];
                    if (v !== 0) { c.coef[base + ZIGZAG[k]] = (v << 1) | reader.bits(1); k++; }
                    else { skipped++; k++; }
                  }
                  if (k > se) {
                    // End of scan range: consume coefficient bits to keep reader synced
                    if (s === 1) reader.bits(1); else receiveExtend(reader, s);
                    break;
                  }
                  const newCoef = s === 1 ? (reader.bits(1) ? 1 : -1) : receiveExtend(reader, s);
                  c.coef[base + ZIGZAG[k]] = newCoef;
                  k++;
                }
              }
            }
          }
        }
        if (restartInterval > 0 && (b + 1) % restartInterval === 0 && b + 1 < totalBlocks) {
          c.dcPred = 0;
          reader.restart();
        }
      }
      c.scanned = true;
      return;
    }

    // interleaved scan (baseline): MCUs in raster order, all components
    const scanComps = comps.map((sc) => {
      const c = sof.comps.find((x) => x.id === sc.cs);
      if (!c) throw bad('JPEG scan references unknown component');
      const dcTab = dcTabs[sc.td];
      const acTab = se > 0 ? acTabs[sc.ta] : null; // AC table only needed for AC scans
      if (!dcTab) throw bad('JPEG missing Huffman table');
      if (se > 0 && !acTab) throw bad('JPEG missing Huffman table');
      c.dcPred = 0;
      c.scanned = true;
      return { c, dcTab, acTab };
    });



    let mcuCount = 0;
    for (let my = 0; my < mcusY; my++) {
      for (let mx = 0; mx < mcusX; mx++) {
        for (const { c, dcTab, acTab } of scanComps) {
          for (let j = 0; j < c.v; j++) {
            for (let i = 0; i < c.h; i++) {
              const bx = mx * c.h + i;
              const by = my * c.v + j;
              const base = (by * c.blocksX + bx) * 64;
              if (ss === 0 && ah > 0) {
                // DC refinement scan: shift in 1 refinement bit, DC only
                c.coef[base] = (c.coef[base] << 1) | reader.bits(1);
              } else {
                blk.fill(0);
                const s = decodeSym(reader, dcTab);
                const dcVal = receiveExtend(reader, s);
                c.dcPred += dcVal;
                blk[0] = c.dcPred;
                if (se > 0) {
                  let k = 1;
                  while (k <= 63) {
                    const rs = decodeSym(reader, acTab);
                    const r = rs >> 4;
                    const sz = rs & 15;
                    if (sz === 0) {
                      if (r < 15) break; // EOB
                      k += 16; // ZRL (may run past 63 -> block done)
                    } else {
                      k += r;
                      if (k > 63) throw bad('corrupt JPEG AC data');
                      const acv = receiveExtend(reader, sz);
                      blk[ZIGZAG[k]] = acv;
                      k++;
                    }
                  }
                }
                if (bx < c.blocksX && by < c.blocksY) c.coef.set(blk, base);
                if (typeof process !== 'undefined' && process.env.DEBUG_COEF && mx === 0 && my === 0) {
                  const nz = [];
                  for (let z = 0; z < 64; z++) if (blk[z] !== 0) nz.push(z + '=' + blk[z]);
                  console.error('MCU0 block c=' + c.id + ' [' + nz.join(',') + ']');
                }
              }
            }
          }
        }
        mcuCount++;
        if (restartInterval > 0 && mcuCount % restartInterval === 0 && mcuCount < mcusX * mcusY) {
          for (const { c } of scanComps) c.dcPred = 0;
          reader.restart();
        }
      }
    }
  }

  /* ---- marker loop (pre-scanned index) ----
   * Progressive JPEGs may have DHT/DQT markers interleaved between SOS scans.
   * The bit reader can consume marker bytes as scan data (treating 0xFF XX as
   * unstuffed data), so using reader.pos to find the next marker would skip
   * over intervening DHT/DQT markers. Pre-scanning all marker positions avoids
   * this problem entirely.
   */
  const markers = [];
  let mp = 2;
  while (mp + 1 < buf.length) {
    if (buf[mp] !== 0xff) { mp++; continue; }
    const m = buf[mp + 1];
    if (m === 0xff) { mp++; continue; } // fill byte
    if (m === 0x00) { mp += 2; continue; } // stuffed byte
    const mpos = mp;
    mp += 2;
    if (m === 0xd9) { markers.push({ pos: mpos, marker: m }); break; } // EOI
    if ((m >= 0xd0 && m <= 0xd7) || m === 0x01) continue; // RST / TEM
    if (mp + 2 > buf.length) break;
    const segLen = buf.readUInt16BE(mp);
    if (segLen < 2 || mp + segLen > buf.length) throw bad('invalid JPEG segment length');
    if (markers.length >= 16384) throw bad('too many JPEG segments');
    markers.push({ pos: mpos, marker: m, segLen, data: mp });
    mp += segLen;
  }

  let mi = 0;
  while (mi < markers.length) {
    const mrk = markers[mi];
    const marker = mrk.marker;
    const mpos = mrk.pos;

    if (marker === 0xd9) break; // EOI

    let seg;
    if (mrk.segLen !== undefined) {
      // mrk.data points to the segment length field; skip it to get the data
      seg = buf.subarray(mrk.data + 2, mrk.data + mrk.segLen);
    }

    if (marker === 0xdb) { // DQT
      let p = 0;
      while (p < seg.length) {
        const pq = seg[p] >> 4;
        const tq = seg[p] & 15;
        p++;
        const tab = new Uint16Array(64);
        for (let i = 0; i < 64; i++) {
          const v = pq === 0 ? seg[p++] : seg.readUInt16BE(p);
          if (pq !== 0) p += 2;
          tab[ZIGZAG[i]] = v;
        }
        qt[tq] = tab;
      }
    } else if (marker === 0xc4) { // DHT
      let p = 0;
      while (p < seg.length) {
        const cls = seg[p] >> 4;
        const id = seg[p] & 15;
        p++;
        const counts = Array.from(seg.subarray(p, p + 16));
        p += 16;
        const total = counts.reduce((a, b) => a + b, 0);
        const symbols = Array.from(seg.subarray(p, p + total));
        p += total;
        (cls === 0 ? dcTabs : acTabs)[id] = buildHuff(counts, symbols);
      }
    } else if (marker === 0xdd) { // DRI
      restartInterval = seg.readUInt16BE(0);
    } else if (marker === 0xc0 || marker === 0xc2) { // SOF0 / SOF2
      if (sof || seg.length < 6) throw bad('invalid JPEG frame');
      const precision = seg[0];
      const h = seg.readUInt16BE(1);
      const w = seg.readUInt16BE(3);
      const ncomp = seg[5];
      // Validate before allocating coefficient arrays or decoding any scans.
      if (precision !== 8) throw bad('only 8-bit JPEG supported');
      if (!w || !h || w * h > ABSOLUTE_LIMIT) throw bad('JPEG dimensions too large');
      if (ncomp !== 1 && ncomp !== 3) throw bad('unsupported JPEG component count');
      if (seg.length !== 6 + 3 * ncomp) throw bad('invalid JPEG frame components');
      const comps = [];
      for (let i = 0; i < ncomp; i++) {
        comps.push({ id: seg[6 + i * 3], h: seg[7 + i * 3] >> 4, v: seg[7 + i * 3] & 15, tq: seg[8 + i * 3] });
      }
      if (new Set(comps.map(c => c.id)).size !== ncomp || comps.some(c => c.h < 1 || c.h > 4 || c.v < 1 || c.v > 4) || comps.reduce((sum, c) => sum + c.h * c.v, 0) > 10) throw bad('invalid JPEG sampling factors');
      sof = { w, h, comps, progressive: marker === 0xc2, precision };
      maxH = Math.max(...comps.map((c) => c.h));
      maxV = Math.max(...comps.map((c) => c.v));
      mcusX = Math.ceil(w / (8 * maxH));
      mcusY = Math.ceil(h / (8 * maxV));
      for (const c of comps) {
        c.blocksX = Math.ceil(Math.ceil((w * c.h) / maxH) / 8);
        c.blocksY = Math.ceil(Math.ceil((h * c.v) / maxV) / 8);
        c.coef = new Int16Array(c.blocksX * c.blocksY * 64);
        c.dcPred = 0;
        c.scanned = false;
      }
    } else if (marker === 0xee && seg.length >= 12 && seg.toString('ascii', 0, 5) === 'Adobe') {
      adobe = seg[11];
    } else if (marker === 0xda) { // SOS: decode the scan
      if (!sof || ++scansDone > 256 || !seg.length) throw bad('invalid or excessive JPEG scans');
      const ns = seg[0];
      if (!ns || ns > sof.comps.length || seg.length !== 4 + 2 * ns) throw bad('invalid JPEG scan header');
      const scanComps = [];
      for (let i = 0; i < ns; i++) scanComps.push({ cs: seg[1 + i * 2], td: seg[2 + i * 2] >> 4, ta: seg[2 + i * 2] & 15 });
      const header = { comps: scanComps, ss: seg[1 + ns * 2], se: seg[2 + ns * 2], ah: seg[3 + ns * 2] >> 4, al: seg[3 + ns * 2] & 15 };
      const reader = makeReader(mrk.data + mrk.segLen);
      decodeScan(reader, header);
    } else if (marker >= 0xc1 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc && marker !== 0xc9) {
      throw bad('unsupported JPEG SOF marker 0x' + marker.toString(16));
    }

    mi++;
  }
  if (!sof) throw bad('JPEG missing SOF');
  if (sof.precision !== 8) throw bad('only 8-bit JPEG supported');
  if (!sof.w || !sof.h || sof.w * sof.h > ABSOLUTE_LIMIT) throw bad('JPEG dimensions too large');
  if (!scansDone) throw bad('JPEG missing SOS');
  if (sof.comps.length === 4) throw bad('CMYK JPEG not supported');
  if (sof.comps.length !== 1 && sof.comps.length !== 3) throw bad('unsupported JPEG component count');
  for (const c of sof.comps) if (!c.scanned) throw bad('JPEG missing scan for a component');

  return finishDecode();

  function finishDecode() {
    // libjpeg jpeg_idct_islow (AAN integer IDCT) — matches PIL's integer IDCT.
    const CONST_BITS = 13, PASS1_BITS = 2;
    const FIX_0_298631336 = 2446, FIX_0_390180644 = 3196;
    const FIX_0_541196100 = 4433, FIX_0_765366865 = 6270, FIX_0_899976223 = 7373;
    const FIX_1_175875602 = 9633, FIX_1_501321110 = 12299, FIX_1_847759065 = 15137;
    const FIX_1_961570560 = 16069, FIX_2_053119869 = 16819, FIX_2_562915447 = 20995;
    const FIX_3_072711026 = 25172;
    // MULTIPLY: pure integer multiplication (no rounding)
    function MULTIPLY(v, c) { return v * c; }
    // DESCALE: (x + (1 << (n-1))) >> n — rounding right shift
    function DESCLE(x, n) { return Math.floor(x / (1 << n) + 0.5); }
    function clamp8(v) { return v < 0 ? 0 : v > 255 ? 255 : v; }

    function idctBlock(coef, base, qtab, out, outOff, outStride) {
      // Dequantize in natural (raster) order — all integer arithmetic
      // Use Float64Array to hold exact integers (JS numbers are exact to 2^53,
      // avoiding Int32Array overflow in AAN intermediate values).
      const f = new Float64Array(64);
      for (let i = 0; i < 64; i++) f[i] = coef[base + i] * qtab[i];
      const ws = new Float64Array(64);

      // ---- Pass 1: columns -> ws ----
      for (let c = 0; c < 8; c++) {
        const f0 = f[c], f1 = f[8+c], f2 = f[16+c], f3 = f[24+c];
        const f4 = f[32+c], f5 = f[40+c], f6 = f[48+c], f7 = f[56+c];

        // DC-only short circuit
        if (f1===0 && f2===0 && f3===0 && f4===0 && f5===0 && f6===0 && f7===0) {
          const dcval = f0 * 4; // << PASS1_BITS
          for (let r = 0; r < 8; r++) ws[r*8+c] = dcval;
          continue;
        }

        // Even part
        let z2 = f2, z3 = f6;
        let z1 = MULTIPLY(z2 + z3, FIX_0_541196100);
        let tmp2 = z1 + MULTIPLY(z3, -FIX_1_847759065);
        let tmp3 = z1 + MULTIPLY(z2, FIX_0_765366865);

        z2 = f0; z3 = f4;
        let tmp0 = (z2 + z3) * 8192; // << CONST_BITS
        let tmp1 = (z2 - z3) * 8192;

        let tmp10 = tmp0 + tmp3, tmp13 = tmp0 - tmp3;
        let tmp11 = tmp1 + tmp2, tmp12 = tmp1 - tmp2;

        // Odd part
        tmp0 = f7; tmp1 = f5; tmp2 = f3; tmp3 = f1;
        z1 = tmp0 + tmp3;
        z2 = tmp1 + tmp2;
        z3 = tmp0 + tmp2;
        let z4 = tmp1 + tmp3;
        let z5 = MULTIPLY(z3 + z4, FIX_1_175875602);
        tmp0 = MULTIPLY(tmp0, FIX_0_298631336);
        tmp1 = MULTIPLY(tmp1, FIX_2_053119869);
        tmp2 = MULTIPLY(tmp2, FIX_3_072711026);
        tmp3 = MULTIPLY(tmp3, FIX_1_501321110);
        z1 = MULTIPLY(z1, -FIX_0_899976223);
        z2 = MULTIPLY(z2, -FIX_2_562915447);
        z3 = MULTIPLY(z3, -FIX_1_961570560);
        z4 = MULTIPLY(z4, -FIX_0_390180644);
        z3 += z5; z4 += z5;
        tmp0 += z1 + z3;
        tmp1 += z2 + z4;
        tmp2 += z2 + z3;
        tmp3 += z1 + z4;

        ws[0*8+c] = DESCLE(tmp10 + tmp3, CONST_BITS - PASS1_BITS);   // >> 11
        ws[7*8+c] = DESCLE(tmp10 - tmp3, CONST_BITS - PASS1_BITS);
        ws[1*8+c] = DESCLE(tmp11 + tmp2, CONST_BITS - PASS1_BITS);
        ws[6*8+c] = DESCLE(tmp11 - tmp2, CONST_BITS - PASS1_BITS);
        ws[2*8+c] = DESCLE(tmp12 + tmp1, CONST_BITS - PASS1_BITS);
        ws[5*8+c] = DESCLE(tmp12 - tmp1, CONST_BITS - PASS1_BITS);
        ws[3*8+c] = DESCLE(tmp13 + tmp0, CONST_BITS - PASS1_BITS);
        ws[4*8+c] = DESCLE(tmp13 - tmp0, CONST_BITS - PASS1_BITS);
      }

      // ---- Pass 2: rows -> output ----
      for (let r = 0; r < 8; r++) {
        const w0 = ws[r*8+0], w1 = ws[r*8+1], w2 = ws[r*8+2], w3 = ws[r*8+3];
        const w4 = ws[r*8+4], w5 = ws[r*8+5], w6 = ws[r*8+6], w7 = ws[r*8+7];

        // DC-only short circuit
        if (w1===0 && w2===0 && w3===0 && w4===0 && w5===0 && w6===0 && w7===0) {
          const v = DESCLE(w0, PASS1_BITS + 3) + 128; // / 32, + level shift
          const cv = clamp8(v);
          const o = outOff + r * outStride;
          for (let c = 0; c < 8; c++) out[o+c] = cv;
          continue;
        }

        // Even part
        let z2 = w2, z3 = w6;
        let z1 = MULTIPLY(z2 + z3, FIX_0_541196100);
        let tmp2 = z1 + MULTIPLY(z3, -FIX_1_847759065);
        let tmp3 = z1 + MULTIPLY(z2, FIX_0_765366865);

        z2 = w0; z3 = w4;
        let tmp0 = (z2 + z3) * 8192; // << CONST_BITS
        let tmp1 = (z2 - z3) * 8192;

        let tmp10 = tmp0 + tmp3, tmp13 = tmp0 - tmp3;
        let tmp11 = tmp1 + tmp2, tmp12 = tmp1 - tmp2;

        // Odd part
        tmp0 = w7; tmp1 = w5; tmp2 = w3; tmp3 = w1;
        z1 = tmp0 + tmp3;
        z2 = tmp1 + tmp2;
        z3 = tmp0 + tmp2;
        let z4 = tmp1 + tmp3;
        let z5 = MULTIPLY(z3 + z4, FIX_1_175875602);
        tmp0 = MULTIPLY(tmp0, FIX_0_298631336);
        tmp1 = MULTIPLY(tmp1, FIX_2_053119869);
        tmp2 = MULTIPLY(tmp2, FIX_3_072711026);
        tmp3 = MULTIPLY(tmp3, FIX_1_501321110);
        z1 = MULTIPLY(z1, -FIX_0_899976223);
        z2 = MULTIPLY(z2, -FIX_2_562915447);
        z3 = MULTIPLY(z3, -FIX_1_961570560);
        z4 = MULTIPLY(z4, -FIX_0_390180644);
        z3 += z5; z4 += z5;
        tmp0 += z1 + z3;
        tmp1 += z2 + z4;
        tmp2 += z2 + z3;
        tmp3 += z1 + z4;

        const DESC = CONST_BITS + PASS1_BITS + 3; // 18
        const o = outOff + r * outStride;
        out[o+0] = clamp8(DESCLE(tmp10 + tmp3, DESC) + 128);
        out[o+7] = clamp8(DESCLE(tmp10 - tmp3, DESC) + 128);
        out[o+1] = clamp8(DESCLE(tmp11 + tmp2, DESC) + 128);
        out[o+6] = clamp8(DESCLE(tmp11 - tmp2, DESC) + 128);
        out[o+2] = clamp8(DESCLE(tmp12 + tmp1, DESC) + 128);
        out[o+5] = clamp8(DESCLE(tmp12 - tmp1, DESC) + 128);
        out[o+3] = clamp8(DESCLE(tmp13 + tmp0, DESC) + 128);
        out[o+4] = clamp8(DESCLE(tmp13 - tmp0, DESC) + 128);
      }
    }

    const { w, h } = sof;
    for (const c of sof.comps) {
      const qtab = qt[c.tq];
      if (!qtab) throw bad('JPEG missing quantization table');
      c.plane = new Uint8Array(c.blocksX * 8 * c.blocksY * 8);
      for (let by = 0; by < c.blocksY; by++) {
        for (let bx = 0; bx < c.blocksX; bx++) {
          idctBlock(c.coef, (by * c.blocksX + bx) * 64, qtab, c.plane, by * c.blocksX * 64 + bx * 8, c.blocksX * 8);
        }
      }
      c.coef = null;
      c.pw = c.blocksX * 8;
      c.colMap = new Int32Array(w);
      for (let x = 0; x < w; x++) c.colMap[x] = Math.min(c.pw - 1, Math.floor((x * c.h) / maxH));
      c.rowMap = new Int32Array(h);
      for (let y = 0; y < h; y++) c.rowMap[y] = Math.min(c.blocksY * 8 - 1, Math.floor((y * c.v) / maxV));
    }

    const comps = sof.comps;
    const isRGB = comps.length === 3 && (adobe === 0 || (comps[0].id === 82 && comps[1].id === 71 && comps[2].id === 66));
    const clamp255 = (v) => (v < 0 ? 0 : v > 255 ? 255 : Math.round(v));
    const rgba = Buffer.alloc(w * h * 4);

    // JPEG/JFIF chroma upsampling (matches PIL).
    // Chroma sample (j,i) is centered in the 2x2 luma block at luma pos (2j+1, 2i+1).
    // Inverse: input_pos = (output_pos - 0.5) / R = output_pos/R - 0.25 for R=2.
    // Bilinear interpolation between the 4 surrounding chroma samples.
    function upsamplePlane(plane, pw, ph, hRatio, vRatio, outW, outH) {
      if (hRatio === 1 && vRatio === 1) {
        const out = new Uint8Array(outW * outH);
        for (let y = 0; y < outH; y++)
          for (let x = 0; x < outW; x++) out[y * outW + x] = plane[y * pw + x];
        return out;
      }
      const out = new Uint8Array(outW * outH);
      // JPEG convention: input_pos = output_pos/R - 0.5/R
      // For R=2: input_pos = output_pos/2 - 0.25
      const xOff = hRatio === 2 ? -0.25 : 0;
      const yOff = vRatio === 2 ? -0.25 : 0;
      const effW = Math.ceil(outW / hRatio);
      const effH = Math.ceil(outH / vRatio);
      for (let y = 0; y < outH; y++) {
        const cyPos = y / vRatio + yOff;
        let jy = Math.floor(cyPos);
        let fy;
        if (jy < 0) { jy = 0; fy = 0; }
        else if (jy >= effH - 1) { jy = effH - 1; fy = 1; }
        else { fy = cyPos - jy; if (fy < 0) fy = 0; if (fy > 1) fy = 1; }
        const fy0 = 1 - fy;
        const fy1 = fy;
        const rowOff0 = jy * pw;
        const rowOff1 = Math.min(jy + 1, effH - 1) * pw;
        const base = y * outW;
        for (let x = 0; x < outW; x++) {
          const cxPos = x / hRatio + xOff;
          let jx = Math.floor(cxPos);
          let fx;
          if (jx < 0) { jx = 0; fx = 0; }
          else if (jx >= effW - 1) { jx = effW - 1; fx = 1; }
          else { fx = cxPos - jx; if (fx < 0) fx = 0; if (fx > 1) fx = 1; }
          const fx0 = 1 - fx;
          const fx1 = fx;
          const x1 = Math.min(jx + 1, effW - 1);
          const v00 = plane[rowOff0 + jx];
          const v01 = plane[rowOff0 + x1];
          const v10 = plane[rowOff1 + jx];
          const v11 = plane[rowOff1 + x1];
          const v0 = v00 * fx0 + v01 * fx1;
          const v1 = v10 * fx0 + v11 * fx1;
          out[base + x] = (v0 * fy0 + v1 * fy1) + 0.5 | 0;
        }
      }
      return out;
    }

    if (comps.length === 1) {
      const c = comps[0];
      for (let y = 0; y < h; y++) {
        const rowOff = c.rowMap[y] * c.pw;
        for (let x = 0; x < w; x++) {
          const v = c.plane[rowOff + c.colMap[x]];
          const di = (y * w + x) * 4;
          rgba[di] = rgba[di + 1] = rgba[di + 2] = v;
          rgba[di + 3] = 255;
        }
      }
    } else if (isRGB) {
      const [cr, cg, cb] = comps;
      for (let y = 0; y < h; y++) {
        const ro = [cr.rowMap[y] * cr.pw, cg.rowMap[y] * cg.pw, cb.rowMap[y] * cb.pw];
        for (let x = 0; x < w; x++) {
          const di = (y * w + x) * 4;
          rgba[di] = cr.plane[ro[0] + cr.colMap[x]];
          rgba[di + 1] = cg.plane[ro[1] + cg.colMap[x]];
          rgba[di + 2] = cb.plane[ro[2] + cb.colMap[x]];
          rgba[di + 3] = 255;
        }
      }
    } else {
      const [cy, ccb, ccr] = comps;
      const cbH = maxH / ccb.h, cbV = maxV / ccb.v;
      const crH = maxH / ccr.h, crV = maxV / ccr.v;
      const cbUp = upsamplePlane(ccb.plane, ccb.pw, ccb.blocksY * 8, cbH, cbV, w, h);
      const crUp = upsamplePlane(ccr.plane, ccr.pw, ccr.blocksY * 8, crH, crV, w, h);
      for (let y = 0; y < h; y++) {
        const yOff = y * w;
        const cyRowOff = cy.rowMap[y] * cy.pw;
        for (let x = 0; x < w; x++) {
          const di = (yOff + x) * 4;
          const Y = cy.plane[cyRowOff + cy.colMap[x]];
          const Cb = cbUp[yOff + x] - 128;
          const Cr = crUp[yOff + x] - 128;
          rgba[di] = clamp255(Y + 1.402 * Cr);
          rgba[di + 1] = clamp255(Y - 0.344136 * Cb - 0.714136 * Cr);
          rgba[di + 2] = clamp255(Y + 1.772 * Cb);
          rgba[di + 3] = 255;
        }
      }
    }
    return { w, h, rgba };
  }
}

/* ------------------------------------------------------- pure-JS PNG encode */
/** Encode RGBA8 as a PNG (filter-0 rows, zlib level 6). */
function encodePNG(w, h, rgba) {
  const raw = Buffer.alloc(h * (w * 4 + 1));
  for (let y = 0; y < h; y++) {
    const rowStart = y * (w * 4 + 1);
    raw[rowStart] = 0;
    rgba.copy(raw, rowStart + 1, y * w * 4, (y + 1) * w * 4);
  }
  const idat = zlib.deflateSync(raw, { level: 6 });
  const chunks = [];
  const chunk = (type, data) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const typeBuf = Buffer.from(type, 'ascii');
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])));
    chunks.push(len, typeBuf, data, crc);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // color type: truecolor + alpha
  chunk('IHDR', ihdr);
  chunk('IDAT', idat);
  chunk('IEND', Buffer.alloc(0));
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), ...chunks]);
}

/** Decode an image buffer by magic bytes (PNG or JPEG) to RGBA8. */
function decodeImageByMagic(buf) {
  if (buf.length >= 8 && buf.readUInt32BE(0) === 0x89504e47) return decodePNG(buf);
  if (buf.length >= 2 && buf[0] === 0xff && buf[1] === 0xd8) return decodeJPEG(buf);
  throw Object.assign(new Error('unsupported image format (PNG or JPEG required)'), { code: 400 });
}

/* ------------------------------------------------------- inference helpers */
/** Run ISNet on RGBA pixels; resolves to the raw float32 mask (1024x1024, [0,1]). */
async function runMask(rgba, w, h, signal) {
  return queueInfer(async () => {
    signal?.throwIfAborted();
    const { ort, session } = await getEngine();
    signal?.throwIfAborted();
    const input = new ort.Tensor('float32', rgbaToInput(rgba, w, h), [1, 3, 1024, 1024]);
    const out = await session.run({ input }, ['output']);
    return out.output.data;
  });
}

/* ------------------------------------------------------- tiled inference (>40 MP) */
/** Hard caps. Images up to DIRECT_LIMIT run in one pass; larger images
 * (up to ABSOLUTE_LIMIT) are processed in overlapping tiles and stitched. */
const DIRECT_LIMIT = 40_000_000;      // 40 MP — single-pass inference
const configuredPixelLimit = Number(process.env.TOOLS_AI_MAX_IMAGE_PIXELS);
const ABSOLUTE_LIMIT = Number.isSafeInteger(configuredPixelLimit) && configuredPixelLimit > 0
  ? Math.min(configuredPixelLimit, 160_000_000) : 16_000_000; // safer default; raising it needs substantial RAM
const configuredBatchPixels = Number(process.env.TOOLS_AI_MAX_BATCH_PIXELS);
const BATCH_PIXEL_LIMIT = Number.isSafeInteger(configuredBatchPixels) && configuredBatchPixels > 0 ? Math.min(configuredBatchPixels, 160_000_000) : 16_000_000;
const TILE_SIZE = 2048;               // per-tile pixel dimension
function maskDimensions(w, h) { return w * h > DIRECT_LIMIT ? { width: w, height: h } : { width: 1024, height: 1024 }; }
const TILE_OVERLAP = 64;              // overlap pixels between tiles for blending

/** Bilinear upscale a 1024×1024 float32 mask to W×H. */
function upscaleMask1024(mask1024, W, H) {
  const S = 1024;
  const out = new Float32Array(W * H);
  for (let y = 0; y < H; y++) {
    const sy = Math.min(S - 1, Math.max(0, ((y + 0.5) * S) / H - 0.5));
    const y0 = Math.floor(sy);
    const y1 = Math.min(S - 1, y0 + 1);
    const fy = sy - y0;
    const baseY = y * W;
    for (let x = 0; x < W; x++) {
      const sx = Math.min(S - 1, Math.max(0, ((x + 0.5) * S) / W - 0.5));
      const x0 = Math.floor(sx);
      const x1 = Math.min(S - 1, x0 + 1);
      const fx = sx - x0;
      const m =
        mask1024[y0 * S + x0] * (1 - fx) * (1 - fy) +
        mask1024[y0 * S + x1] * fx * (1 - fy) +
        mask1024[y1 * S + x0] * (1 - fx) * fy +
        mask1024[y1 * S + x1] * fx * fy;
      out[baseY + x] = m;
    }
  }
  return out;
}

/** Tiled inference for images larger than DIRECT_LIMIT.
 * Splits into overlapping TILE_SIZE×TILE_SIZE tiles, runs runMask on each,
 * upscales each 1024×1024 mask back to tile size, and stitches with
 * linear blending at overlaps; visible seams may still occur.
 */
async function tileInfer(rgba, w, h, options = {}) {
  const ts = options.tileSize ?? TILE_SIZE;
  const ov = options.overlap ?? TILE_OVERLAP;
  const infer = options.infer ?? runMask;
  const xs = tileStarts(w, ts, ov);
  const ys = tileStarts(h, ts, ov);

  const acc = new Float32Array(w * h).fill(0);
  const wsum = new Float32Array(w * h).fill(0);

  for (const ty of ys) {
    for (const tx of xs) {
      options.signal?.throwIfAborted();
      const tw = Math.min(ts, w - tx);
      const th = Math.min(ts, h - ty);

      // Extract tile RGBA (row-major copy)
      const tileRgba = new Uint8ClampedArray(tw * th * 4);
      for (let y = 0; y < th; y++) {
        const src = ((ty + y) * w + tx) * 4;
        tileRgba.set(rgba.subarray(src, src + tw * 4), y * tw * 4);
      }

      // Inference on tile -> 1024×1024 mask, then upscale to tile size
      const mask1024 = await infer(tileRgba, tw, th, options.signal);
      options.signal?.throwIfAborted();
      const maskTile = upscaleMask1024(mask1024, tw, th);

      // Weight mask: full weight in center, tapering to 0 at overlap edges
      const weight = new Float32Array(tw * th);
      for (let y = 0; y < th; y++) {
        const wy = tileWeight(y, th, ty, h, ov);
        const baseT = y * tw;
        for (let x = 0; x < tw; x++) {
          const wx = tileWeight(x, tw, tx, w, ov);
          weight[baseT + x] = wx * wy;
        }
      }

      // Accumulate into full-res buffers
      for (let y = 0; y < th; y++) {
        const base = (ty + y) * w + tx;
        const baseT = y * tw;
        for (let x = 0; x < tw; x++) {
          acc[base + x] += maskTile[baseT + x] * weight[baseT + x];
          wsum[base + x] += weight[baseT + x];
        }
      }
    }
  }

  // Normalize accumulated masks by weight sum
  const out = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) {
    out[i] = wsum[i] > 0 ? acc[i] / wsum[i] : 0;
  }
  return out;
}

/* ------------------------------------------------------- alpha matting (guided filter) */
/** Separable box filter: O(N) local mean over a (2r+1)x(2r+1) window.
 * data: Float32Array [H*W]; returns Float32Array [H*W].
 */
function boxFilter(data, W, H, r) {
  const N = W * H;
  const out = new Float32Array(N);

  // Horizontal pass
  const tmp = new Float32Array(N);
  for (let y = 0; y < H; y++) {
    const base = y * W;
    let sum = 0;
    for (let x = 0; x <= Math.min(r, W - 1); x++) sum += data[base + x];
    tmp[base] = sum / Math.min(r + 1, W);
    for (let x = 1; x < W; x++) {
      const addIdx = x + r;
      const removeIdx = x - r - 1;
      if (addIdx < W) sum += data[base + addIdx];
      if (removeIdx >= 0) sum -= data[base + removeIdx];
      const cnt = Math.min(x + r, W - 1) - Math.max(x - r, 0) + 1;
      tmp[base + x] = sum / cnt;
    }
  }

  // Vertical pass
  for (let x = 0; x < W; x++) {
    let sum = 0;
    for (let y = 0; y <= Math.min(r, H - 1); y++) sum += tmp[y * W + x];
    out[x] = sum / Math.min(r + 1, H);
    for (let y = 1; y < H; y++) {
      const addIdx = (y + r) * W + x;
      const removeIdx = (y - r - 1) * W + x;
      if (y + r < H) sum += tmp[addIdx];
      if (y - r - 1 >= 0) sum -= tmp[removeIdx];
      const cnt = Math.min(y + r, H - 1) - Math.max(y - r, 0) + 1;
      out[y * W + x] = sum / cnt;
    }
  }
  return out;
}

/** Guided filter refinement for alpha matting.
 * guidance: Float32Array [H*W] luminance in [0,1] (downsampled original image)
 * input:    Float32Array [H*W] soft alpha mask in [0,1]
 * Returns refined mask Float32Array [H*W] in [0,1].
 */
function guidedFilterRefine(guidance, input, W, H, radius, epsilon) {
  const N = W * H;
  const meanI = boxFilter(guidance, W, H, radius);
  const meanP = boxFilter(input, W, H, radius);

  const Ip = new Float32Array(N);
  const II = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    Ip[i] = guidance[i] * input[i];
    II[i] = guidance[i] * guidance[i];
  }
  const meanIp = boxFilter(Ip, W, H, radius);
  const meanII = boxFilter(II, W, H, radius);

  const a = new Float32Array(N);
  const b = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    const varI = meanII[i] - meanI[i] * meanI[i];
    const covIp = meanIp[i] - meanI[i] * meanP[i];
    a[i] = covIp / (varI + epsilon);
    b[i] = meanP[i] - a[i] * meanI[i];
  }

  const meanA = boxFilter(a, W, H, radius);
  const meanB = boxFilter(b, W, H, radius);

  const out = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    out[i] = meanA[i] * guidance[i] + meanB[i];
    if (out[i] < 0) out[i] = 0;
    if (out[i] > 1) out[i] = 1;
  }
  return out;
}

/** Downsample RGBA8 to luminance [0,1] at SxS for guided-filter guidance. */
function rgbaToLuminance(rgba, w, h, S) {
  const lum = new Float32Array(S * S);
  for (let y = 0; y < S; y++) {
    const sy = Math.min(h - 1, Math.max(0, ((y + 0.5) * h) / S - 0.5));
    const y0 = Math.floor(sy);
    const y1 = Math.min(h - 1, y0 + 1);
    const fy = sy - y0;
    for (let x = 0; x < S; x++) {
      const sx = Math.min(w - 1, Math.max(0, ((x + 0.5) * w) / S - 0.5));
      const x0 = Math.floor(sx);
      const x1 = Math.min(w - 1, x0 + 1);
      const fx = sx - x0;
      const i00 = (y0 * w + x0) * 4;
      const i10 = (y0 * w + x1) * 4;
      const i01 = (y1 * w + x0) * 4;
      const i11 = (y1 * w + x1) * 4;
      const l00 = 0.299 * rgba[i00] + 0.587 * rgba[i00 + 1] + 0.114 * rgba[i00 + 2];
      const l10 = 0.299 * rgba[i10] + 0.587 * rgba[i10 + 1] + 0.114 * rgba[i10 + 2];
      const l01 = 0.299 * rgba[i01] + 0.587 * rgba[i01 + 1] + 0.114 * rgba[i01 + 2];
      const l11 = 0.299 * rgba[i11] + 0.587 * rgba[i11 + 1] + 0.114 * rgba[i11 + 2];
      const v =
        (l00 * (1 - fx) + l10 * fx) * (1 - fy) +
        (l01 * (1 - fx) + l11 * fx) * fy;
      lum[y * S + x] = v / 255;
    }
  }
  return lum;
}

/** Apply a 1024x1024 float mask to an RGBA image at native resolution (mirrors the client).
 * When settings.matting is true, the soft mask is refined with a guided filter
 * using the original image as guidance (preserves hair/fine edges).
 */
function compositeRGBA(decoded, mask, settings, maskSize = maskDimensions(decoded.w, decoded.h)) {
  const { w, h, rgba } = decoded;
  const { width: mw, height: mh } = maskSize;
  if (mask.length !== mw * mh) throw Object.assign(new Error('invalid mask dimensions'), { code: 500 });
  if (settings.matting && (mw !== 1024 || mh !== 1024)) throw Object.assign(new Error('Matting is not supported for tiled images'), { code: 422 });
  const S = 1024;
  const th = settings.threshold;
  const f = Math.max(0.004, settings.feather);
  const lo = th - f;
  const hi = th + f;
  const g = settings.gamma;

  let refined = mask;
  if (settings.matting) {
    const guidance = rgbaToLuminance(rgba, w, h, S);
    refined = guidedFilterRefine(guidance, mask, S, S, 1, 0.01);
  }

  const out = Buffer.alloc(w * h * 4);
  for (let y = 0; y < h; y++) {
    const sy = Math.min(mh - 1, Math.max(0, ((y + 0.5) * mh) / h - 0.5));
    const y0 = Math.floor(sy);
    const y1 = Math.min(mh - 1, y0 + 1);
    const fy = sy - y0;
    for (let x = 0; x < w; x++) {
      const sx = Math.min(mw - 1, Math.max(0, ((x + 0.5) * mw) / w - 0.5));
      const x0 = Math.floor(sx);
      const x1 = Math.min(mw - 1, x0 + 1);
      const fx = sx - x0;
      const m =
        refined[y0 * mw + x0] * (1 - fx) * (1 - fy) +
        refined[y0 * mw + x1] * fx * (1 - fy) +
        refined[y1 * mw + x0] * (1 - fx) * fy +
        refined[y1 * mw + x1] * fx * fy;
      let a = (m - lo) / (hi - lo);
      a = a < 0 ? 0 : a > 1 ? 1 : a;
      a = a * a * (3 - 2 * a); // smoothstep
      if (g !== 1) a = Math.pow(a, g);
      const si = (y * w + x) * 4;
      out[si] = rgba[si];
      out[si + 1] = rgba[si + 1];
      out[si + 2] = rgba[si + 2];
      out[si + 3] = Math.round(a * rgba[si + 3]);
    }
  }

  // Decontaminate: strip estimated background color from semi-transparent fringes.
  if (settings.decontaminate) {
    const bg = estimateBackgroundRGBA(rgba, w, h);
    decontaminateRGBA(out, rgba, w, h, bg);
  }

  return out;
}

/** Estimate background RGBA from border strips of the image. */
function estimateBackgroundRGBA(rgba, w, h) {
  const bandX = Math.min(w, Math.max(4, Math.round(Math.min(w, h) * 0.03)));
  const bandY = Math.min(h, Math.max(4, Math.round(Math.min(w, h) * 0.03)));
  let r = 0, g = 0, b = 0, a = 0, n = 0;
  const add = (x, y) => {
    const i = (y * w + x) * 4;
    r += rgba[i]; g += rgba[i + 1]; b += rgba[i + 2]; a += rgba[i + 3]; n++;
  };
  // Top and bottom strips
  for (let x = 0; x < w; x++) {
    for (let y = 0; y < bandY; y++) { add(x, y); add(x, h - 1 - y); }
  }
  // Left and right strips (avoid double-counting corners)
  for (let y = bandY; y < h - bandY; y++) {
    for (let x = 0; x < bandX; x++) { add(x, y); add(w - 1 - x, y); }
  }
  return { r: r / n, g: g / n, b: b / n, a: a / n };
}

/** Remove estimated background color from semi-transparent edge fringes.
 * For each pixel with alpha > 0, per channel: new = (px - bg*(1-a)) / a, clamped [0,255].
 */
function decontaminateRGBA(out, rgba, w, h, bg) {
  const ba = bg.a / 255;
  for (let i = 0; i < w * h; i++) {
    const alpha = out[i * 4 + 3];
    if (alpha <= 0) continue;
    const invA = 1 - alpha / 255;
    if (invA <= 0) continue;
    const k = invA / (alpha / 255);
    for (let c = 0; c < 3; c++) {
      const px = rgba[i * 4 + c];
      const bgc = [bg.r, bg.g, bg.b][c];
      let v = (px - bgc * invA) / (alpha / 255);
      v = v < 0 ? 0 : v > 255 ? 255 : v;
      out[i * 4 + c] = Math.round(v);
    }
  }
}

/* ESPCN has a fixed 200x200 luminance input. Process overlapping tiles instead
   of stretching every image to a square; preserve the original chroma and alpha. */
const UPSCALE_IN = 200;
const UPSCALE_SCALE = 4;
const UPSCALE_MARGIN = 8;
const UPSCALE_CORE = UPSCALE_IN - 2 * UPSCALE_MARGIN;
const UPSCALE_MAX = 512;

function capUpscaleInput(rgba, w, h) {
  const scale = Math.min(1, UPSCALE_MAX / Math.max(w, h));
  if (scale === 1) return { rgba, w, h };
  const nw = Math.max(1, Math.round(w * scale));
  const nh = Math.max(1, Math.round(h * scale));
  const out = Buffer.alloc(nw * nh * 4);
  for (let y = 0; y < nh; y++) for (let x = 0; x < nw; x++) {
    const src = (Math.min(h - 1, Math.floor(y / scale)) * w + Math.min(w - 1, Math.floor(x / scale))) * 4;
    const dst = (y * nw + x) * 4;
    for (let c = 0; c < 4; c++) out[dst + c] = rgba[src + c];
  }
  return { rgba: out, w: nw, h: nh };
}

/** Bilinearly downsample an RGBA image; used only for the explicit 2× mode. */
function downscaleRgba(input, width, height, factor = 2) {
  const ow = Math.max(1, Math.round(width / factor));
  const oh = Math.max(1, Math.round(height / factor));
  const output = Buffer.alloc(ow * oh * 4);
  const sx = width / ow;
  const sy = height / oh;
  for (let y = 0; y < oh; y++) for (let x = 0; x < ow; x++) {
    const srcX = Math.max(0, Math.min(width - 1, (x + 0.5) * sx - 0.5));
    const srcY = Math.max(0, Math.min(height - 1, (y + 0.5) * sy - 0.5));
    const x0 = Math.floor(srcX), y0 = Math.floor(srcY);
    const x1 = Math.min(width - 1, x0 + 1), y1 = Math.min(height - 1, y0 + 1);
    const fx = srcX - x0, fy = srcY - y0;
    const dst = (y * ow + x) * 4;
    for (let c = 0; c < 4; c++) {
      const p00 = input[(y0 * width + x0) * 4 + c];
      const p10 = input[(y0 * width + x1) * 4 + c];
      const p01 = input[(y1 * width + x0) * 4 + c];
      const p11 = input[(y1 * width + x1) * 4 + c];
      const top = p00 + (p10 - p00) * fx;
      const bottom = p01 + (p11 - p01) * fx;
      output[dst + c] = Math.max(0, Math.min(255, Math.round(top + (bottom - top) * fy)));
    }
  }
  return { w: ow, h: oh, rgba: output };
}

async function runUpscale(input, width, height, signal) {
  return queueInfer(async () => {
    signal?.throwIfAborted();
    const { ort, session } = await getUpscaleEngine();
    signal?.throwIfAborted();
    const { rgba, w, h } = capUpscaleInput(input, width, height);
    const ow = w * UPSCALE_SCALE, oh = h * UPSCALE_SCALE;
    const output = Buffer.alloc(ow * oh * 4);
    for (let ty = 0; ty < h; ty += UPSCALE_CORE) {
      for (let tx = 0; tx < w; tx += UPSCALE_CORE) {
        signal?.throwIfAborted();
        const tile = new Float32Array(UPSCALE_IN * UPSCALE_IN);
        for (let y = 0; y < UPSCALE_IN; y++) for (let x = 0; x < UPSCALE_IN; x++) {
          const px = Math.max(0, Math.min(w - 1, tx + x - UPSCALE_MARGIN));
          const py = Math.max(0, Math.min(h - 1, ty + y - UPSCALE_MARGIN));
          const i = (py * w + px) * 4;
          tile[y * UPSCALE_IN + x] = (0.299 * rgba[i] + 0.587 * rgba[i + 1] + 0.114 * rgba[i + 2]) / 255;
        }
        const tensor = new ort.Tensor('float32', tile, [1, 1, UPSCALE_IN, UPSCALE_IN]);
        const result = await session.run({ 'input.1': tensor }, session.outputNames);
        signal?.throwIfAborted();
        const f32 = result[session.outputNames[0]].data;
        const tw = Math.min(UPSCALE_CORE, w - tx) * UPSCALE_SCALE;
        const th = Math.min(UPSCALE_CORE, h - ty) * UPSCALE_SCALE;
        for (let y = 0; y < th; y++) for (let x = 0; x < tw; x++) {
          const ox = tx * UPSCALE_SCALE + x, oy = ty * UPSCALE_SCALE + y;
          const src = (Math.floor(oy / UPSCALE_SCALE) * w + Math.floor(ox / UPSCALE_SCALE)) * 4;
          const dst = (oy * ow + ox) * 4;
          const oldY = 0.299 * rgba[src] + 0.587 * rgba[src + 1] + 0.114 * rgba[src + 2];
          const newY = f32[(y + UPSCALE_MARGIN * UPSCALE_SCALE) * (UPSCALE_IN * UPSCALE_SCALE) + x + UPSCALE_MARGIN * UPSCALE_SCALE] * 255;
          for (let c = 0; c < 3; c++) output[dst + c] = Math.max(0, Math.min(255, Math.round(rgba[src + c] + newY - oldY)));
          output[dst + 3] = rgba[src + 3];
        }
      }
    }
    return { w: ow, h: oh, rgba: output };
  });
}

/* ------------------------------------------------------- SSRF-guarded fetch */
/** True for loopback / private / link-local / reserved / multicast addresses. */
function isPrivateIP(ip) {
  const s = String(ip).split('%')[0].toLowerCase(); // strip IPv6 zone id
  if (net.isIPv4(s)) {
    const [a, b] = s.split('.').map(Number);
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true; // link-local (cloud metadata)
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && (b === 168 || b === 0 || b === 88)) return true; // LAN, IETF special, 6to4 relay
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT shared space
    if (a === 198 && (b === 18 || b === 19 || b === 51)) return true; // TEST-NET-2
    if (a === 203 && b === 0) return true; // TEST-NET-3
    if (a >= 224) return true; // multicast + reserved
    return false;
  }
  if (net.isIPv6(s)) {
    if (s === '::1' || s === '::') return true;
    if (s.startsWith('::ffff:')) {
      // IPv4-mapped: check the embedded v4 address (dotted or hex form)
      const rest = s.slice(7);
      if (rest.includes('.')) return isPrivateIP(rest);
      const parts = rest.split(':').map((p) => parseInt(p, 16));
      if (parts.length === 2 && parts.every((p) => Number.isFinite(p))) {
        return isPrivateIP(`${parts[0] >> 8}.${parts[0] & 255}.${parts[1] >> 8}.${parts[1] & 255}`);
      }
      return true;
    }
    const hx = s.split(':');
    const first = parseInt(hx[0] || '0', 16);
    if (first < 0x2000 || first > 0x3fff) return true;
    if ((first & 0xfe00) === 0xfc00) return true; // unique-local fc00::/7
    if ((first & 0xffc0) === 0xfe80) return true; // link-local fe80::/10
    if ((first & 0xff00) === 0xff00) return true; // multicast
    if (first === 0x2001 && ([0, 0xdb8].includes(parseInt(hx[1] || '0', 16)))) return true; // docs / Teredo
    if (first === 0x2002) return true; // 6to4
    if (s.startsWith('64:ff9b:')) return true; // NAT64 well-known prefix
    if (s.startsWith('100::')) return true; // discard-only
    return false;
  }
  return true; // unparseable -> block
}

const MAX_FETCH_BYTES = 20 * 1024 * 1024;
const ALLOWED_IMAGE_CT = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/bmp', 'image/avif']);

// DNS lookups cannot necessarily be cancelled by the OS, but do not let one
// keep the HTTP handler and inference admission slot alive indefinitely.
function awaitWithSignal(promise, signal) {
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const aborted = () => reject(signal.reason);
    signal.addEventListener('abort', aborted, { once: true });
    promise.then(value => { signal.removeEventListener('abort', aborted); resolve(value); },
      error => { signal.removeEventListener('abort', aborted); reject(error); });
  });
}

/** Fetch with pinned DNS and one end-to-end deadline across lookup and redirects. */
async function fetchImageBytes(urlStr, depth = 0, options = {}) {
  const bad = (m, code = 400) => Object.assign(new Error(m), { code });
  const timeoutValue = Number(process.env.TOOLS_AI_FETCH_TIMEOUT_MS);
  const timeout = Number.isSafeInteger(timeoutValue) && timeoutValue >= 100 && timeoutValue <= 300_000 ? timeoutValue : 15_000;
  const controller = new AbortController();
  const external = options.signal;
  const abort = () => controller.abort(external.reason);
  if (external?.aborted) abort();
  else external?.addEventListener('abort', abort, { once: true });
  const timer = setTimeout(() => controller.abort(bad('fetch timed out', 504)), timeout);
  timer.unref?.();
  const signal = controller.signal;
  try {
    return await fetchHop(urlStr, depth);
  } finally {
    clearTimeout(timer);
    external?.removeEventListener('abort', abort);
  }

  async function fetchHop(current, hop) {
    signal.throwIfAborted();
    if (hop > 3) throw bad('too many redirects', 502);
    let u;
    try { u = new URL(current); } catch { throw bad('invalid URL'); }
    if (u.protocol !== 'http:' && u.protocol !== 'https:') throw bad('only http(s) URLs allowed');
    if (u.username || u.password) throw bad('URLs with credentials not allowed');
    const host = u.hostname.replace(/^\[|\]$/g, '').toLowerCase();
    const allowPrivate = process.env.TOOLS_AI_ALLOW_PRIVATE_FETCH === '1';
    if (!allowPrivate && (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal'))) throw bad('blocked host: ' + host);
    let addrs;
    try { addrs = await awaitWithSignal(dns.lookup(host, { all: true, verbatim: true }), signal); }
    catch (err) { if (signal.aborted) throw signal.reason; throw bad('DNS lookup failed for ' + host, 502); }
    if (!addrs.length) throw bad('DNS lookup failed for ' + host, 502);
    if (!allowPrivate && addrs.some(a => isPrivateIP(a.address))) throw bad('blocked: URL resolves to a private/reserved address');
    const selected = addrs[0];
    signal.throwIfAborted();
    const response = await new Promise((resolve, reject) => {
      const transport = u.protocol === 'https:' ? https : http;
      const request = transport.request(u, {
        headers: { 'User-Agent': 'ToolsAI/0.4 (+fetch-by-url)', Accept: 'image/*' },
        // Preserve URL Host/SNI while connecting only to a validated address.
        lookup: (_host, opts, callback) => opts.all
          ? callback(null, [selected]) : callback(null, selected.address, selected.family),
      }, res => {
        const status = res.statusCode || 0;
        if (status >= 300 && status < 400) {
          const location = res.headers.location;
          res.destroy();
          if (!location) return reject(bad('redirect without location', 502));
          return resolve({ redirect: location });
        }
        if (status < 200 || status >= 300) { res.destroy(); return reject(bad('upstream HTTP ' + status, 502)); }
        const ct = String(res.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
        if (!ALLOWED_IMAGE_CT.has(ct)) { res.destroy(); return reject(bad('unsupported content-type: ' + (ct || '(none)'))); }
        const length = Number(res.headers['content-length']);
        if (Number.isFinite(length) && length > MAX_FETCH_BYTES) { res.destroy(); return reject(bad('image too large (max 20 MB)', 413)); }
        const chunks = [];
        let total = 0;
        res.on('data', chunk => {
          total += chunk.length;
          if (total > MAX_FETCH_BYTES) { const err = bad('image too large (max 20 MB)', 413); reject(err); request.destroy(err); return; }
          chunks.push(chunk);
        });
        res.on('end', () => resolve({ buf: Buffer.concat(chunks), ct }));
        res.on('error', err => reject(signal.aborted ? signal.reason : bad('fetch failed: ' + err.message, 502)));
        res.on('aborted', () => reject(signal.aborted ? signal.reason : bad('upstream response aborted', 502)));
      });
      const onAbort = () => request.destroy(signal.reason);
      signal.addEventListener('abort', onAbort, { once: true });
      request.on('close', () => signal.removeEventListener('abort', onAbort));
      request.on('error', err => reject(signal.aborted ? signal.reason : Number.isInteger(err.code) ? err : bad('fetch failed: ' + err.message, 502)));
      request.end();
    });
    if (!response.redirect) return response;
    let next;
    try { next = new URL(response.redirect, u).href; } catch { throw bad('invalid redirect URL', 502); }
    return fetchHop(next, hop + 1);
  }
}

function sanitizeName(name) {
  const clean = String(name || 'image').replace(/[^a-zA-Z0-9._-]/g, '_').replace(/^\.+/, '').slice(0, 60);
  return clean || 'image';
}

/* ------------------------------------------------------- request handlers */
function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    const tooLarge = () => Object.assign(new Error('payload too large'), { code: 413 });
    const declared = Number(req.headers['content-length']);
    if (Number.isFinite(declared) && declared > limit) { req.resume(); reject(tooLarge()); return; }
    const configuredTimeout = Number(process.env.TOOLS_AI_UPLOAD_TIMEOUT_MS);
    const timeout = Number.isSafeInteger(configuredTimeout) && configuredTimeout >= 100 && configuredTimeout <= 300000 ? configuredTimeout : 60000;
    const chunks = [];
    let size = 0, failed = false;
    const fail = (error) => {
      if (failed) return;
      failed = true; clearTimeout(timer); chunks.length = 0; reject(error); req.resume();
    };
    const timer = setTimeout(() => fail(Object.assign(new Error('upload timed out'), { code: 408 })), timeout);
    timer.unref?.();
    req.on('data', (c) => {
      if (failed) return;
      size += c.length;
      if (size > limit) { fail(tooLarge()); return; }
      chunks.push(c);
    });
    req.on('end', () => { if (!failed) { clearTimeout(timer); resolve(Buffer.concat(chunks)); } });
    req.on('aborted', () => fail(Object.assign(new Error('request aborted'), { code: 400 })));
    req.on('error', fail);
  });
}

async function handleInfer(req, res, url, work) {
  const ctype = String(req.headers['content-type'] || '').split(';')[0].trim();
  let w;
  let h;
  let rgba;
  if (ctype === 'application/json') {
    // fetch-by-URL: {"url": "https://…"} — server fetches (SSRF-guarded) + decodes PNG/JPEG
    const body = await readBody(req, 64 * 1024);
    let payload;
    try {
      payload = JSON.parse(body.toString('utf8'));
    } catch {
      return sendJSON(res, 400, { error: 'invalid JSON body' });
    }
    if (!payload || typeof payload.url !== 'string' || !payload.url) {
      return sendJSON(res, 400, { error: 'expected {"url": "https://…"} (server fetches + decodes PNG/JPEG)' });
    }
    const { buf } = await fetchImageBytes(payload.url, 0, { signal: work.signal });
    const decoded = decodeImageByMagic(buf);
    w = decoded.w;
    h = decoded.h;
    rgba = decoded.rgba;
  } else if (ctype === 'image/png') {
    const body = await readBody(req, ABSOLUTE_LIMIT * 4 + 1024 * 1024);
    const decoded = decodePNG(body);
    w = decoded.w;
    h = decoded.h;
    rgba = decoded.rgba;
  } else {
    w = Number(url.searchParams.get('w'));
    h = Number(url.searchParams.get('h'));
    if (!Number.isInteger(w) || !Number.isInteger(h) || w <= 0 || h <= 0 || w * h > ABSOLUTE_LIMIT) {
      return sendJSON(res, 400, { error: 'valid ?w=&h= required (max ' + ABSOLUTE_LIMIT + ' px), or POST image/png, or JSON {"url": "https://…"}' });
    }
    rgba = await readBody(req, w * h * 4 + 1024);
    if (rgba.length !== w * h * 4) {
      return sendJSON(res, 400, { error: `expected ${w * h * 4} bytes of RGBA, got ${rgba.length}` });
    }
  }
  if (w * h > DIRECT_LIMIT && url.searchParams.get('matting') === '1') return sendJSON(res, 422, { error: 'Matting is not supported for tiled images' });
  const t0 = Date.now();
  let f32;
  try {
    work.signal.throwIfAborted();
    f32 = await work.run(w * h > DIRECT_LIMIT
      ? tileInfer(rgba, w, h, { signal: work.signal }) : runMask(rgba, w, h, work.signal));
    work.signal.throwIfAborted();
  } catch (err) {
    stats.errors += 1;
    console.warn('[tools-ai] infer failed:', err.message);
    if (res.destroyed) return;
    const status = Number(err.code) >= 400 ? Number(err.code) : 500;
    return sendJSON(res, status, { error: err.message || 'inference failed', ...(status === 504 ? { timeoutMs: INFER_TIMEOUT_MS } : {}) });
  }

  const num = (v, dflt, lo2, hi2) => {
    if (v === null || v === undefined || v === '') return dflt;
    const n = Number(v);
    return Number.isFinite(n) ? Math.min(hi2, Math.max(lo2, n)) : dflt;
  };
  const settings = {
    threshold: num(url.searchParams.get('threshold'), 0.5, 0.05, 0.95),
    feather: num(url.searchParams.get('feather'), 0.08, 0, 0.4),
    gamma: num(url.searchParams.get('gamma'), 1, 0.4, 2.2),
    matting: url.searchParams.get('matting') === '1',
    decontaminate: url.searchParams.get('decontaminate') === '1',
  };
  const wantComposited = settings.matting || settings.decontaminate;
  const ms = Date.now() - t0;
  stats.inferRequests += 1;
  stats.inferMsTotal += ms;
  if (wantComposited) {
    const decoded = { w, h, rgba };
    const out = compositeRGBA(decoded, f32, settings);
    const png = encodePNG(w, h, out);
    securityHeaders(res);
    res.writeHead(200, {
      'Content-Type': 'image/png',
      'Content-Length': png.length,
      'X-Matting': String(settings.matting),
      'X-Decontaminate': String(settings.decontaminate),
      'X-Infer-Ms': String(ms),
      'Cache-Control': 'no-store',
    });
    res.end(png);
    return;
  }
  const maskU16 = new Uint16Array(f32.length);
  for (let i = 0; i < f32.length; i++) maskU16[i] = Math.round(Math.min(1, Math.max(0, f32[i])) * 65535);
  const dimensions = maskDimensions(w, h);
  console.log(`[tools-ai] infer ${w}x${h} -> mask ${dimensions.width}x${dimensions.height} in ${ms}ms`);
  securityHeaders(res);
  res.writeHead(200, {
    'Content-Type': 'application/octet-stream',
    'Content-Length': maskU16.length * 2,
    'X-Mask-Width': String(dimensions.width),
    'X-Mask-Height': String(dimensions.height),
    'X-Infer-Ms': String(ms),
    'Cache-Control': 'no-store',
  });
  res.end(Buffer.from(maskU16.buffer, maskU16.byteOffset, maskU16.byteLength));
}

/** POST /api/infer/plugin/<id> — run inference for a registered plugin tool.
 * Accepts image/png body or JSON {"url": "https://…"} (SSRF-guarded).
 * Returns composited RGBA8 PNG (image/png) using the plugin's own settings.
 */
async function handlePluginInfer(req, res, url, pluginId, work) {
  const plugin = plugins.get(pluginId);
  if (!plugin) return sendJSON(res, 404, { error: `unknown plugin: ${pluginId}` });

  const ctype = String(req.headers['content-type'] || '').split(';')[0].trim();
  let w, h, rgba;

  if (ctype === 'application/json') {
    const body = await readBody(req, 64 * 1024);
    let payload;
    try { payload = JSON.parse(body.toString('utf8')); } catch { return sendJSON(res, 400, { error: 'invalid JSON body' }); }
    if (!payload || typeof payload.url !== 'string' || !payload.url) {
      return sendJSON(res, 400, { error: 'expected {"url": "https://…"}' });
    }
    const { buf } = await fetchImageBytes(payload.url, 0, { signal: work.signal });
    const decoded = decodeImageByMagic(buf);
    w = decoded.w; h = decoded.h; rgba = decoded.rgba;
  } else if (ctype === 'image/png') {
    const body = await readBody(req, ABSOLUTE_LIMIT * 4 + 1024 * 1024);
    const decoded = decodePNG(body);
    w = decoded.w; h = decoded.h; rgba = decoded.rgba;
  } else {
    return sendJSON(res, 400, { error: 'POST image/png or JSON {"url": "https://…"}' });
  }

  if (w * h > DIRECT_LIMIT && url.searchParams.get('matting') === '1') return sendJSON(res, 422, { error: 'Matting is not supported for tiled images' });
  const t0 = Date.now();
  work.signal.throwIfAborted();
  const { f32, w: fw, h: fh } = await work.run(runPluginInfer(pluginId, rgba, w, h, work.signal));
  work.signal.throwIfAborted();
  const ms = Date.now() - t0;
  stats.inferRequests += 1;
  stats.inferMsTotal += ms;

  // Composite using settings from URL query params (or defaults)
  const num = (v, dflt, lo2, hi2) => {
    if (v === null || v === undefined || v === '') return dflt;
    const n = Number(v);
    return Number.isFinite(n) ? Math.min(hi2, Math.max(lo2, n)) : dflt;
  };
  // settings come from URL query params for plugin inference
  const psettings = {
    threshold: num(url.searchParams.get('threshold'), 0.5, 0.05, 0.95),
    feather: num(url.searchParams.get('feather'), 0.08, 0, 0.4),
    gamma: num(url.searchParams.get('gamma'), 1, 0.4, 2.2),
    matting: url.searchParams.get('matting') === '1',
    decontaminate: url.searchParams.get('decontaminate') === '1',
  };

  const decoded = { w: fw, h: fh, rgba };
  const out = compositeRGBA(decoded, f32, psettings);
  const png = encodePNG(fw, fh, out);
  securityHeaders(res);
  res.writeHead(200, {
    'Content-Type': 'image/png',
    'Content-Length': png.length,
    'X-Plugin': pluginId,
    'X-Infer-Ms': String(ms),
    'Cache-Control': 'no-store',
  });
  res.end(png);
}

/** POST /api/fetch-image — SSRF-guarded image proxy for the "load from URL" UI flow. */
async function handleFetchImage(req, res) {
  const body = await readBody(req, 64 * 1024);
  let payload;
  try {
    payload = JSON.parse(body.toString('utf8'));
  } catch {
    return sendJSON(res, 400, { error: 'invalid JSON body' });
  }
  if (!payload || typeof payload.url !== 'string' || !payload.url) {
    return sendJSON(res, 400, { error: 'expected {"url": "https://…"}' });
  }
  const controller = new AbortController();
  const onClose = () => { if (!res.writableEnded) controller.abort(); };
  res.once('close', onClose);
  let buf, ct;
  try { ({ buf, ct } = await fetchImageBytes(payload.url, 0, { signal: controller.signal })); }
  finally { res.removeListener('close', onClose); }
  if (res.destroyed) return;
  securityHeaders(res);
  res.writeHead(200, {
    'Content-Type': ct,
    'Content-Length': buf.length,
    'Cache-Control': 'no-store',
  });
  res.end(buf);
}

/** POST /api/infer/upscale — server-side ESPCN upscaling.
 * Accepts image/png or JSON {"url": "https://…"} (SSRF-guarded fetch + decode).
 * scale=4 (default) is native x4; scale=2 is x4 followed by bilinear 2× downsample.
 * Input is capped at 512px max dim; final output is at most 2048px (4×) or 1024px (2×).
 */
async function handleUpscale(req, res, url, work) {
  const scaleParam = url.searchParams.get('scale');
  const scale = scaleParam === null ? 4 : Number(scaleParam);
  if (scale !== 2 && scale !== 4) return sendJSON(res, 400, { error: 'scale must be 2 or 4' });
  const ctype = String(req.headers['content-type'] || '').split(';')[0].trim();
  let w;
  let h;
  let rgba;
  if (ctype === 'application/json') {
    const body = await readBody(req, 64 * 1024);
    let payload;
    try {
      payload = JSON.parse(body.toString('utf8'));
    } catch {
      return sendJSON(res, 400, { error: 'invalid JSON body' });
    }
    if (!payload || typeof payload.url !== 'string' || !payload.url) {
      return sendJSON(res, 400, { error: 'expected {"url": "https://…"}' });
    }
    const { buf } = await fetchImageBytes(payload.url, 0, { signal: work.signal });
    const decoded = decodeImageByMagic(buf);
    w = decoded.w;
    h = decoded.h;
    rgba = decoded.rgba;
  } else if (ctype === 'image/png') {
    const body = await readBody(req, ABSOLUTE_LIMIT * 4 + 1024 * 1024);
    const decoded = decodePNG(body);
    w = decoded.w;
    h = decoded.h;
    rgba = decoded.rgba;
  } else {
    return sendJSON(res, 400, { error: 'POST image/png or JSON {"url": "https://…"}' });
  }
  const t0 = Date.now();
  work.signal.throwIfAborted();
  const upscaled = await work.run(runUpscale(rgba, w, h, work.signal));
  // The checked-in model is x4. The optional 2× mode is explicitly a
  // downsampled x4 result, not a claim of a separate native x2 model.
  const { w: ow, h: oh, rgba: outRgba } = scale === 2
    ? downscaleRgba(upscaled.rgba, upscaled.w, upscaled.h, 2)
    : upscaled;
  work.signal.throwIfAborted();
  const png = encodePNG(ow, oh, outRgba);
  const ms = Date.now() - t0;
  stats.inferRequests += 1;
  stats.inferMsTotal += ms;
  console.log(`[tools-ai] upscale ${w}x${h} -> ${ow}x${oh} (scale ${scale}) in ${ms}ms`);
  securityHeaders(res);
  res.writeHead(200, {
    'Content-Type': 'image/png',
    'Content-Length': png.length,
    'X-Upscale-Width': String(ow),
    'X-Upscale-Height': String(oh),
    'X-Infer-Ms': String(ms),
    'Cache-Control': 'no-store',
  });
  res.end(png);
}

/**
 * POST /api/infer/face-blur — detect and blur faces and, when requested, plates.
 * Accepts image/png or raw RGBA bytes with ?w=&h=. Models stay on the server;
 * callers must explicitly opt in before sending a private image.
 */
async function handleFaceBlur(req, res, url, work) {
  const ctype = String(req.headers['content-type'] || '').split(';')[0].trim();
  let w;
  let h;
  let rgba;
  if (ctype === 'image/png') {
    const body = await readBody(req, ABSOLUTE_LIMIT * 4 + 1024 * 1024);
    const decoded = decodePNG(body);
    w = decoded.w;
    h = decoded.h;
    rgba = decoded.rgba;
  } else if (ctype === 'application/octet-stream') {
    w = Number(url.searchParams.get('w'));
    h = Number(url.searchParams.get('h'));
    if (!Number.isInteger(w) || !Number.isInteger(h) || w <= 0 || h <= 0 || w * h > ABSOLUTE_LIMIT) {
      return sendJSON(res, 400, { error: `valid ?w=&h= required (max ${ABSOLUTE_LIMIT} px)` });
    }
    rgba = await readBody(req, w * h * 4 + 1024);
    if (rgba.length !== w * h * 4) return sendJSON(res, 400, { error: `expected ${w * h * 4} bytes of RGBA, got ${rgba.length}` });
  } else {
    return sendJSON(res, 400, { error: 'POST image/png or raw RGBA application/octet-stream with ?w=&h=' });
  }

  const num = (value, fallback, low, high) => {
    const n = Number(value);
    return Number.isFinite(n) ? Math.min(high, Math.max(low, n)) : fallback;
  };
  const settings = {
    faces: url.searchParams.get('faces') !== '0',
    plates: url.searchParams.get('plates') === '1',
    blurStrength: num(url.searchParams.get('blur'), 25, 5, 100),
    faceThreshold: num(url.searchParams.get('faceThreshold'), 0.6, 0.3, 0.95),
    plateThreshold: num(url.searchParams.get('plateThreshold'), 0.8, 0.5, 0.99),
  };
  if (!settings.faces && !settings.plates) return sendJSON(res, 400, { error: 'enable face or plate detection' });

  const t0 = Date.now();
  work.signal.throwIfAborted();
  const regions = await work.run(detectPrivacyRegions(rgba, w, h, settings, work.signal));
  work.signal.throwIfAborted();
  const output = blurPrivacyRegions(rgba, w, h, regions, settings.blurStrength);
  const png = encodePNG(w, h, output);
  const ms = Date.now() - t0;
  stats.inferRequests += 1;
  stats.inferMsTotal += ms;
  console.log(`[tools-ai] face-blur ${w}x${h}: ${regions.length} region(s) in ${ms}ms`);
  securityHeaders(res);
  res.writeHead(200, {
    'Content-Type': 'image/png',
    'Content-Length': png.length,
    'X-Blur-Regions': String(regions.length),
    'X-Blur-Faces': String(regions.filter(region => region.type === 'face').length),
    'X-Blur-Plates': String(regions.filter(region => region.type === 'plate').length),
    'X-Infer-Ms': String(ms),
    'Cache-Control': 'no-store',
  });
  res.end(png);
}

/**
 * POST /api/infer/remove-bg/batch — server-side batch:
 * {"items":[{"url":"https://…"} | {"name":"x","png":"<base64>"}], "settings":{...}}
 * Returns a ZIP of RGBA PNG cutouts; per-item failures land in errors.json.
 */
async function handleBatch(req, res, work) {
  const body = await readBody(req, 32 * 1024 * 1024);
  let payload;
  try {
    payload = JSON.parse(body.toString('utf8'));
  } catch {
    return sendJSON(res, 400, { error: 'invalid JSON body' });
  }
  const items = payload && Array.isArray(payload.items) ? payload.items : null;
  if (!items || !items.length || items.length > 12) {
    return sendJSON(res, 400, { error: 'expected {"items": [...]} with 1..12 entries' });
  }
  const s = payload.settings || {};
  const num = (v, dflt, lo, hi) => {
    if (v === null || v === undefined || v === '') return dflt;
    const n = Number(v);
    return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : dflt;
  };
  const settings = {
    threshold: num(s.threshold, 0.5, 0.05, 0.95),
    feather: num(s.feather, 0.08, 0, 0.4),
    gamma: num(s.gamma, 1, 0.4, 2.2),
    matting: s.matting === true || s.matting === '1',
    decontaminate: s.decontaminate === true || s.decontaminate === '1',
  };
  const entries = [];
  const errors = [];
  let completedPixels = 0;
  for (let i = 0; i < items.length; i++) {
    work.signal.throwIfAborted();
    const item = items[i] || {};
    const name = sanitizeName(item.name || `image-${i + 1}`);
    try {
      let imgBuf;
      if (typeof item.url === 'string' && item.url) {
        imgBuf = (await fetchImageBytes(item.url, 0, { signal: work.signal })).buf;
      } else if (typeof item.png === 'string' && item.png) {
        imgBuf = Buffer.from(item.png, 'base64');
      } else {
        throw Object.assign(new Error('item needs "url" or "png"'), { code: 400 });
      }
      const decoded = decodeImageByMagic(imgBuf);
      const pixels = decoded.w * decoded.h;
      if (completedPixels + pixels > BATCH_PIXEL_LIMIT) throw Object.assign(new Error(`batch cumulative pixel limit exceeded (${BATCH_PIXEL_LIMIT})`), { code: 413 });
      if (pixels > DIRECT_LIMIT && settings.matting) throw Object.assign(new Error('Matting is not supported for tiled images'), { code: 422 });
      work.signal.throwIfAborted();
      const mask = await work.run(pixels > DIRECT_LIMIT ? tileInfer(decoded.rgba, decoded.w, decoded.h, { signal: work.signal }) : runMask(decoded.rgba, decoded.w, decoded.h, work.signal));
      work.signal.throwIfAborted();
      const out = compositeRGBA(decoded, mask, settings);
      entries.push({ name: `${String(i + 1).padStart(2, '0')}-${name}.png`, data: encodePNG(decoded.w, decoded.h, out) });
      completedPixels += pixels;
      console.log(`[tools-ai] batch ${i + 1}/${items.length} ${name}: ${decoded.w}x${decoded.h} ok`);
    } catch (e) {
      if (work.signal.aborted || e.code === 504) throw e;
      console.error(`[tools-ai] batch item ${i + 1} (${name}) failed:`, e.message);
      errors.push({ index: i, name, error: e.message });
    }
  }
  if (errors.length) entries.push({ name: 'errors.json', data: Buffer.from(JSON.stringify(errors, null, 2)) });
  if (!entries.length || (entries.length === 1 && errors.length)) {
    return sendJSON(res, 400, { error: 'all batch items failed', errors });
  }
  const zip = makeZip(entries.map((e) => ({ name: e.name, data: new Uint8Array(e.data) })));
  securityHeaders(res);
  res.writeHead(200, {
    'Content-Type': 'application/zip',
    'Content-Length': zip.length,
    'Content-Disposition': 'attachment; filename="tools-ai-batch.zip"',
    'Cache-Control': 'no-store',
  });
  res.end(Buffer.from(zip));
}

/* Compressible text assets get gzip on the fly (only the small ones: HTML/CSS/JS/MJS/JSON/SVG/manifest).
   Buffers are cached by path+mtime so a hit costs one lookup, not one deflate. */
const gzipCache = new Map(); // filePath -> { key, buf }
const COMPRESSIBLE = new Set(['.html', '.css', '.js', '.mjs', '.json', '.svg', '.webmanifest', '.txt', '.xml', '.md']);
function maybeGzip(req, filePath, ext, st) {
  if (!COMPRESSIBLE.has(ext) || st.size > 2 * 1024 * 1024) return null;
  const accept = String(req.headers['accept-encoding'] || '');
  if (!/\bgzip\b/.test(accept)) return null;
  const key = `${st.size}-${st.mtimeMs}`;
  const hit = gzipCache.get(filePath);
  if (hit && hit.key === key) return hit.buf;
  const buf = gzipSync(readFileSync(filePath), { level: 6 });
  gzipCache.set(filePath, { key, buf });
  if (gzipCache.size > 200) gzipCache.delete(gzipCache.keys().next().value);
  return buf;
}

function serveFile(res, filePath, cacheControl, statusCode = 200) {
  let st;
  try {
    st = statSync(filePath);
  } catch {
    return null;
  }
  if (st.isDirectory()) return null;
  const ext = path.extname(filePath).toLowerCase();
  securityHeaders(res);
  const etag = `W/"${st.size}-${st.mtimeMs.toString(36)}"`;
  const inm = res.req.headers['if-none-match'];
  if (statusCode === 200 && inm && inm.split(',').map((v) => v.trim()).includes(etag)) {
    res.writeHead(304, { ETag: etag, 'Cache-Control': cacheControl });
    return res.end();
  }
  const gz = maybeGzip(res.req, filePath, ext, st);
  const headers = {
    'Content-Type': MIME[ext] || 'application/octet-stream',
    'Last-Modified': st.mtime.toUTCString(),
    'Cache-Control': cacheControl,
    ETag: etag,
    Vary: 'Accept-Encoding',
  };
  if (gz) {
    headers['Content-Encoding'] = 'gzip';
    headers['Content-Length'] = gz.length;
  } else {
    headers['Content-Length'] = st.size;
  }
  res.writeHead(statusCode, headers);
  if (res.req.method === 'HEAD') return res.end();
  if (gz) return res.end(gz);
  const stream = createReadStream(filePath);
  stream.on('error', () => res.destroy());
  stream.pipe(res);
  return true;
}

// A canonical origin must be explicitly configured; never trust Host or proxy headers
// for public sitemap URLs.
function configuredOrigin() {
  if (!process.env.PUBLIC_ORIGIN) return null;
  try {
    const parsed = new URL(process.env.PUBLIC_ORIGIN);
    if (!['http:', 'https:'].includes(parsed.protocol) || parsed.username || parsed.password || parsed.pathname !== '/' || parsed.search || parsed.hash) return null;
    return parsed.origin;
  } catch { return null; }
}

function publicMetadata(res, pathname) {
  const origin = configuredOrigin();
  if (pathname === '/sitemap.xml' && !origin) return sendJSON(res, 503, { error: 'Set PUBLIC_ORIGIN to publish a sitemap.' });
  const registry = JSON.parse(readFileSync(path.join(ROOT, 'config', 'tools.json'), 'utf8'));
  const escapeXml = value => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');
  const pages = ['/', '/roadmap.html', '/privacy.html', '/faq.html', '/about.html', '/api-docs.html', ...registry.tools.filter(t => t.status === 'available' && typeof t.page === 'string' && /^\/tools\/[a-z0-9-]+\.html$/.test(t.page)).map(t => t.page)];
  const body = pathname === '/robots.txt'
    ? `User-agent: *\nAllow: /\nDisallow: /api/\n${origin ? `\nSitemap: ${origin}/sitemap.xml\n` : ''}`
    : `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${pages.map(page => `  <url><loc>${escapeXml(origin + page)}</loc></url>`).join('\n')}\n</urlset>\n`;
  const buf = Buffer.from(body);
  securityHeaders(res);
  res.writeHead(200, { 'Content-Type': pathname === '/robots.txt' ? 'text/plain; charset=utf-8' : 'application/xml; charset=utf-8', 'Content-Length': buf.length, 'Cache-Control': 'no-cache' });
  return res.end(res.req.method === 'HEAD' ? undefined : buf);
}

function allowedApiMethods(pathname) {
  if (['/api/health', '/api/tools', '/api/docs'].includes(pathname)) return ['GET', 'HEAD'];
  if (pathname === '/api/plugins') return ['GET'];
  if (['/api/infer/remove-bg', '/api/infer/remove-bg/batch', '/api/infer/upscale', '/api/infer/face-blur', '/api/fetch-image', '/api/plugins/register'].includes(pathname) || /^\/api\/infer\/plugin\/[a-z0-9-]+$/.test(pathname)) return ['POST'];
  if (/^\/api\/plugins\/[a-z0-9-]+$/.test(pathname)) return ['DELETE'];
  return null;
}

const configuredSlots = Number(process.env.TOOLS_AI_MAX_INFER_REQUESTS);
const MAX_INFER_REQUESTS = Number.isSafeInteger(configuredSlots) && configuredSlots > 0 ? Math.min(configuredSlots, 8) : 1;
const withInferenceSlot = createInferenceAdmission({
  maxRequests: MAX_INFER_REQUESTS,
  timeoutMs: INFER_TIMEOUT_MS,
  onBusy(req, res) {
    res.setHeader('Retry-After', '5');
    req.resume();
    return sendJSON(res, 503, { error: 'Inference service is busy; retry shortly.' });
  },
  onError(res, err) {
    stats.errors += 1;
    if (!res.destroyed && !res.headersSent) {
      const code = Number(err.code) >= 400 ? Number(err.code) : 500;
      return sendJSON(res, code, { error: err.message || 'inference failed', ...(code === 504 ? { timeoutMs: INFER_TIMEOUT_MS } : {}) });
    }
  },
});

const server = http.createServer(async (req, res) => {
  stats.requests += 1;
  let url;
  let pathname;
  try {
    // Host is client supplied and is not needed for routing.
    url = new URL(req.url, 'http://localhost');
    pathname = decodeURIComponent(url.pathname);
  } catch {
    // A malformed escape (e.g. /%zz) used to throw outside the try block and kill the
    // process. Answer 400 instead — a request bug must never take the service down.
    stats.errors += 1;
    return sendJSON(res, 400, { error: 'malformed URL path' });
  }
  try {
    if ((req.method === 'POST' || req.method === 'DELETE') && rateLimitHit(req, url.pathname)) {
      return sendJSON(res, 429, { error: 'too many requests — slow down', retryAfterSec: 60 });
    }
    if (req.method === 'GET' || req.method === 'HEAD') {
      if (pathname === '/robots.txt' || pathname === '/sitemap.xml') return publicMetadata(res, pathname);
      if (pathname === '/api/health') {
        return sendJSON(res, 200, {
          ok: true,
          service: 'tools-ai',
          version: VERSION,
          uptimeSec: Math.round((Date.now() - stats.startedAt) / 1000),
          isolation: { crossOriginIsolatedHint: true },
          engine: engineInfo,
          upscaleEngine: upscaleEngineInfo,
          faceEngine: faceEngineInfo,
          plateEngine: plateEngineInfo,
          model: modelMeta ? { ...modelMeta, cached: true } : { cached: false },
          upscaleModel: upscaleMeta ? { ...upscaleMeta, cached: true } : { cached: false },
          faceModel: faceMeta ? { ...faceMeta, cached: true } : { cached: false },
          plateModel: plateMeta ? { ...plateMeta, cached: true } : { cached: false },
          stats,
        });
      }
      if (pathname === '/api/docs') {
        return serveFile(res, path.join(PUBLIC_DIR, 'api-docs.html'), 'no-cache');
      }
      if (pathname === '/api/tools') {
        const registry = JSON.parse(readFileSync(path.join(ROOT, 'config', 'tools.json'), 'utf8'));
        const pluginList = Array.from(plugins.values()).map(p => ({
          id: p.id, name: p.name, nameBn: p.nameBn, description: p.description,
          descriptionBn: p.descriptionBn, model: p.model, tags: p.tags,
          settings: p.settings, presets: p.presets, status: p.status,
          icon: p.icon, page: p.page, plugin: true,
        }));
        registry.tools = [...registry.tools, ...pluginList];
        return sendJSON(res, 200, registry);
      }
      if (pathname === '/v1/isnet-small.onnx') {
        const buf = await getModel();
        stats.modelServed += 1;
        securityHeaders(res);
        res.writeHead(200, {
          'Content-Type': 'application/octet-stream',
          'Content-Length': buf.length,
          'Cache-Control': 'public, max-age=604800, immutable',
          ETag: `W/"${manifest.models['isnet-small'].sha256.slice(0, 16)}"`,
        });
        if (req.method === 'HEAD') return res.end();
        return res.end(buf);
      }
      if (pathname === '/v1/espcn_x4.onnx') {
        const buf = await getUpscaleModel();
        stats.modelServed += 1;
        securityHeaders(res);
        res.writeHead(200, {
          'Content-Type': 'application/octet-stream',
          'Content-Length': buf.length,
          'Cache-Control': 'public, max-age=604800, immutable',
          ETag: `W/"${manifest.models['espcn-x4'].sha256.slice(0, 16)}"`,
        });
        if (req.method === 'HEAD') return res.end();
        return res.end(buf);
      }
      if (pathname === '/v1/yunet.onnx' || pathname === '/v1/lpd_yunet.onnx') {
        const isFace = pathname === '/v1/yunet.onnx';
        const id = isFace ? 'yunet' : 'lpd-yunet';
        const buf = isFace ? await getFaceModel() : await getPlateModel();
        stats.modelServed += 1;
        securityHeaders(res);
        res.writeHead(200, {
          'Content-Type': 'application/octet-stream',
          'Content-Length': buf.length,
          'Cache-Control': 'public, max-age=604800, immutable',
          ETag: `W/\"${manifest.models[id].sha256.slice(0, 16)}\"`,
        });
        if (req.method === 'HEAD') return res.end();
        return res.end(buf);
      }
    }
    if (req.method === 'POST' && pathname === '/api/infer/remove-bg') {
      return await withInferenceSlot(req, res, work => handleInfer(req, res, url, work));
    }
    if (req.method === 'POST' && pathname === '/api/infer/upscale') {
      return await withInferenceSlot(req, res, work => handleUpscale(req, res, url, work));
    }
    if (req.method === 'POST' && pathname === '/api/infer/face-blur') {
      return await withInferenceSlot(req, res, work => handleFaceBlur(req, res, url, work));
    }
    if (req.method === 'POST' && pathname === '/api/infer/remove-bg/batch') {
      return await withInferenceSlot(req, res, work => handleBatch(req, res, work));
    }
    if (req.method === 'POST' && pathname === '/api/fetch-image') {
      return await handleFetchImage(req, res);
    }
    // -------- plugin SDK routes --------
    if (req.method === 'GET' && pathname === '/api/plugins') {
      const list = Array.from(plugins.values()).map(p => ({
        id: p.id, name: p.name, nameBn: p.nameBn, description: p.description,
        descriptionBn: p.descriptionBn, model: p.model, tags: p.tags,
        settings: p.settings, presets: p.presets, status: p.status,
        icon: p.icon, page: p.page, plugin: true, registeredAt: p.registeredAt,
      }));
      return sendJSON(res, 200, { plugins: list, count: list.length });
    }
    if (req.method === 'POST' && pathname === '/api/plugins/register') {
      if (!pluginWriteAllowed(req)) {
        return sendJSON(res, 403, {
          error: 'plugin registration is restricted',
          hint: ADMIN_KEY
            ? 'send the operator key in x-admin-key'
            : 'set TOOLS_AI_ADMIN_KEY to enable registration',
        });
      }
      const body = await readBody(req, 64 * 1024);
      let def;
      try { def = JSON.parse(body.toString('utf8')); } catch { return sendJSON(res, 400, { error: 'invalid JSON body' }); }
      try {
        const plugin = registerPlugin(def);
        return sendJSON(res, 201, { ok: true, plugin });
      } catch (err) {
        const code = err.code && Number(err.code) >= 400 ? Number(err.code) : 500;
        return sendJSON(res, code, { error: err.message || 'registration failed' });
      }
    }
    const pluginDel = pathname.match(/^\/api\/plugins\/([a-z0-9-]+)$/);
    if (req.method === 'DELETE' && pluginDel) {
      const id = pluginDel[1];
      if (!pluginWriteAllowed(req)) return sendJSON(res, 403, { error: 'plugin registration is restricted' });
      if (!plugins.has(id)) return sendJSON(res, 404, { error: `unknown plugin: ${id}` });
      plugins.delete(id);
      savePlugins();
      return sendJSON(res, 200, { ok: true, id });
    }
    const pluginInfer = pathname.match(/^\/api\/infer\/plugin\/([a-z0-9-]+)$/);
    if (req.method === 'POST' && pluginInfer) {
      return await withInferenceSlot(req, res, work => handlePluginInfer(req, res, url, pluginInfer[1], work));
    }

    if (req.method === 'OPTIONS') {
      securityHeaders(res);
      res.writeHead(204, { Allow: 'GET, HEAD, POST, DELETE, OPTIONS' });
      return res.end();
    }
    if (pathname.startsWith('/api/')) {
      const allowed = allowedApiMethods(pathname);
      if (!allowed) return sendJSON(res, 404, { error: 'API endpoint not found' });
      res.setHeader('Allow', [...allowed, 'OPTIONS'].join(', '));
      return sendJSON(res, 405, { error: `method ${req.method} not allowed on ${pathname}` });
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.setHeader('Allow', 'GET, HEAD, OPTIONS');
      return sendJSON(res, 405, { error: `method ${req.method} not allowed` });
    }

    // static files
    let rel = pathname === '/' ? '/index.html' : pathname;
    const resolved = path.normalize(path.join(PUBLIC_DIR, rel));
    if (!resolved.startsWith(PUBLIC_DIR + path.sep) && resolved !== PUBLIC_DIR) {
      stats.errors += 1;
      return sendJSON(res, 403, { error: 'forbidden' });
    }
    const immutable = rel.startsWith('/vendor/') || rel.startsWith('/assets/');
    if (serveFile(res, resolved, immutable ? 'public, max-age=604800, immutable' : 'no-cache')) return;

    // versioned model assets live outside public/
    if (rel.startsWith('/v1/')) {
      const v1path = path.normalize(path.join(V1_DIR, rel.slice(4)));
      if (v1path.startsWith(V1_DIR + path.sep) && serveFile(res, v1path, 'public, max-age=604800, immutable')) return;
    }

    stats.errors += 1;
    if (serveFile(res, path.join(PUBLIC_DIR, '404.html'), 'no-cache', 404)) return;
    securityHeaders(res);
    res.writeHead(404, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end('<!doctype html><meta charset="utf-8"><title>404</title><body style="font:16px system-ui;padding:3rem"><h1>404</h1><p><a href="/">Tools AI</a></p>');
  } catch (err) {
    stats.errors += 1;
    console.error('[tools-ai] error:', err.message);
    const code = err.code && Number(err.code) >= 400 ? Number(err.code) : 500;
    if (res.destroyed) return;
    if (!res.headersSent) sendJSON(res, code, { error: err.message || 'internal error' });
    else res.destroy();
  }
});

/* pure helpers exported for tests (importing this module does not start the server) */
export {
  decodePNG,
  decodeJPEG,
  encodePNG,
  decodeImageByMagic,
  compositeRGBA,
  maskDimensions,
  tileInfer,
  isPrivateIP,
  fetchImageBytes,
  faceRegionsFromOutputs,
  plateRegionsFromOutputs,
  suppressRegions,
  blurPrivacyRegions,
  downscaleRgba,
};

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  server.listen(PORT, HOST, () => {
    console.log(`[tools-ai] serving on http://${HOST}:${PORT} (root ${ROOT})`);
  });
}