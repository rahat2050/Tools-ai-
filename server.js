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
 *   POST /api/infer/remove-bg     raw RGBA bytes -> uint16 saliency mask (1024x1024)
 *
 * Run: node server.js   (PORT / THREADS env optional)
 */
import http from 'node:http';
import { createReadStream, existsSync, readFileSync, statSync, writeFileSync, mkdirSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import os from 'node:os';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(ROOT, 'public');
const V1_DIR = path.join(ROOT, 'v1');
const CACHE_DIR = path.join(ROOT, '.cache');
const PORT = Number(process.env.PORT || 3000);
const HOST = '0.0.0.0';
const MAX_INFER_PIXELS = 40_000_000;
const INFER_TIMEOUT_MS = 180_000;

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
};

const stats = { startedAt: Date.now(), requests: 0, inferRequests: 0, inferMsTotal: 0, modelServed: 0, errors: 0 };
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
    "default-src 'self'; script-src 'self'; worker-src 'self' blob:; connect-src 'self'; " +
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

async function getModel() {
  if (modelBuffer) return modelBuffer;
  mkdirSync(CACHE_DIR, { recursive: true });
  const diskPath = path.join(CACHE_DIR, 'isnet-small.onnx');
  if (existsSync(diskPath)) {
    const buf = await readFile(diskPath);
    const hash = crypto.createHash('sha256').update(buf).digest('hex');
    if (hash === manifest.model.sha256 && buf.length === manifest.model.size) {
      modelBuffer = buf;
      modelMeta = { source: 'disk-cache', bytes: buf.length, sha256: hash };
      return modelBuffer;
    }
  }
  const t0 = Date.now();
  const chunks = [];
  for (const part of manifest.model.parts) {
    chunks.push(await readFile(path.join(V1_DIR, part)));
  }
  modelBuffer = Buffer.concat(chunks);
  const hash = crypto.createHash('sha256').update(modelBuffer).digest('hex');
  if (hash !== manifest.model.sha256 || modelBuffer.length !== manifest.model.size) {
    modelBuffer = null;
    throw Object.assign(new Error('model checksum mismatch'), { code: 500 });
  }
  writeFileSync(diskPath, modelBuffer); // warm-start cache; safe because sha256 verified
  modelMeta = { source: 'assembled', bytes: modelBuffer.length, sha256: hash, ms: Date.now() - t0 };
  console.log(`[tools-ai] model assembled+verified in ${modelMeta.ms}ms (${modelBuffer.length} bytes)`);
  return modelBuffer;
}

/* ------------------------------------------------------- ORT node engine */
let ortSessionPromise = null;
let engineInfo = { loaded: false };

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

/* serialize inferences so concurrent requests cannot OOM the WASM heap */
let inferQueue = Promise.resolve();
function queueInfer(fn) {
  const run = inferQueue.then(fn, fn);
  inferQueue = run.then(() => undefined, () => undefined);
  return run;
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

/* ------------------------------------------------------- pure-JS PNG decode */
/** Decode 8/16-bit, non-interlaced PNG (color types 0/2/3/6) to RGBA8. */
function decodePNG(buf) {
  const bad = (m) => Object.assign(new Error(m), { code: 400 });
  if (buf.length < 8 || buf.readUInt32BE(0) !== 0x89504e47) throw bad('not a PNG');
  let off = 8;
  let ihdr = null;
  let plte = null;
  let trns = null;
  const idat = [];
  while (off + 8 <= buf.length) {
    const len = buf.readUInt32BE(off);
    const type = buf.toString('ascii', off + 4, off + 8);
    const data = buf.subarray(off + 8, off + 8 + len);
    if (type === 'IHDR') {
      ihdr = { w: data.readUInt32BE(0), h: data.readUInt32BE(4), depth: data[8], ct: data[9], interlace: data[12] };
    } else if (type === 'PLTE') plte = Buffer.from(data);
    else if (type === 'tRNS') trns = Buffer.from(data);
    else if (type === 'IDAT') idat.push(Buffer.from(data));
    else if (type === 'IEND') break;
    off += 12 + len;
  }
  if (!ihdr) throw bad('PNG missing IHDR');
  const { w, h, depth, ct, interlace } = ihdr;
  if (interlace) throw bad('interlaced PNG not supported');
  if (![1, 2, 4, 8, 16].includes(depth)) throw bad('PNG bit depth ' + depth + ' not supported');
  const channels = { 0: 1, 2: 3, 3: 1, 6: 4 }[ct];
  if (!channels) throw bad('PNG color type ' + ct + ' not supported');
  if (!w || !h || w * h > MAX_INFER_PIXELS) throw bad('PNG dimensions too large');

  const raw = zlib.inflateSync(Buffer.concat(idat));
  const bytesPerSample = Math.max(1, depth / 8); // 1 for depth<8 (packed), 1 or 2
  const rowBytes = Math.ceil((w * channels * depth) / 8); // packed scanline bytes
  const bpp = Math.max(1, Math.floor((channels * depth) / 8)); // filter unit in bytes
  if (raw.length < h * (rowBytes + 1)) throw bad('PNG data truncated');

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

  // normalize to one 8-bit sample per channel
  const smp = Buffer.alloc(w * h * channels);
  for (let i = 0; i < w * h * channels; i++) {
    if (depth === 16) smp[i] = unf[i * 2 + 1]; // high byte
    else if (depth === 8) smp[i] = unf[i];
    else {
      // sub-byte: pack bits MSB-first across the scanline
      const px = Math.floor(i / channels);
      const ch = i % channels;
      const bitPos = (px * channels + ch) * depth;
      const byteIdx = bitPos >> 3;
      const shift = 8 - depth - (bitPos & 7);
      smp[i] = (unf[byteIdx] >> shift) & ((1 << depth) - 1);
    }
  }

  // expand to RGBA8
  const rgba = Buffer.alloc(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    const di = i * 4;
    if (ct === 0) {
      const g = smp[i];
      rgba[di] = rgba[di + 1] = rgba[di + 2] = g;
      rgba[di + 3] = 255;
    } else if (ct === 2) {
      rgba[di] = smp[i * 3];
      rgba[di + 1] = smp[i * 3 + 1];
      rgba[di + 2] = smp[i * 3 + 2];
      rgba[di + 3] = 255;
    } else if (ct === 6) {
      rgba[di] = smp[i * 4];
      rgba[di + 1] = smp[i * 4 + 1];
      rgba[di + 2] = smp[i * 4 + 2];
      rgba[di + 3] = smp[i * 4 + 3];
    } else {
      // palette
      const idx = smp[i];
      if (!plte || idx * 3 + 2 >= plte.length) throw bad('PNG palette mismatch');
      rgba[di] = plte[idx * 3];
      rgba[di + 1] = plte[idx * 3 + 1];
      rgba[di + 2] = plte[idx * 3 + 2];
      rgba[di + 3] = trns && idx < trns.length ? trns[idx] : 255;
    }
  }
  return { w, h, rgba };
}

/* ------------------------------------------------------- request handlers */
function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) {
        reject(Object.assign(new Error('payload too large'), { code: 413 }));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

async function handleInfer(req, res, url) {
  const ctype = String(req.headers['content-type'] || '').split(';')[0].trim();
  let w;
  let h;
  let rgba;
  if (ctype === 'image/png') {
    const body = await readBody(req, MAX_INFER_PIXELS * 4 + 1024 * 1024);
    const decoded = decodePNG(body);
    w = decoded.w;
    h = decoded.h;
    rgba = decoded.rgba;
  } else {
    w = Number(url.searchParams.get('w'));
    h = Number(url.searchParams.get('h'));
    if (!Number.isInteger(w) || !Number.isInteger(h) || w <= 0 || h <= 0 || w * h > MAX_INFER_PIXELS) {
      return sendJSON(res, 400, { error: 'valid ?w=&h= required (max ' + MAX_INFER_PIXELS + ' px), or POST image/png' });
    }
    rgba = await readBody(req, w * h * 4 + 1024);
    if (rgba.length !== w * h * 4) {
      return sendJSON(res, 400, { error: `expected ${w * h * 4} bytes of RGBA, got ${rgba.length}` });
    }
  }
  const t0 = Date.now();
  const maskU16 = await queueInfer(async () => {
    const { ort, session } = await getEngine();
    const input = new ort.Tensor('float32', rgbaToInput(rgba, w, h), [1, 3, 1024, 1024]);
    const out = await session.run({ input }, ['output']);
    const f32 = out.output.data;
    const u16 = new Uint16Array(f32.length);
    for (let i = 0; i < f32.length; i++) u16[i] = Math.round(Math.min(1, Math.max(0, f32[i])) * 65535);
    return u16;
  });
  const ms = Date.now() - t0;
  stats.inferRequests += 1;
  stats.inferMsTotal += ms;
  console.log(`[tools-ai] infer ${w}x${h} -> mask 1024x1024 in ${ms}ms`);
  securityHeaders(res);
  res.writeHead(200, {
    'Content-Type': 'application/octet-stream',
    'Content-Length': maskU16.length * 2,
    'X-Mask-Width': '1024',
    'X-Mask-Height': '1024',
    'X-Infer-Ms': String(ms),
    'Cache-Control': 'no-store',
  });
  res.end(Buffer.from(maskU16.buffer, maskU16.byteOffset, maskU16.byteLength));
}

function serveFile(res, filePath, cacheControl) {
  let st;
  try {
    st = statSync(filePath);
  } catch {
    return null;
  }
  if (st.isDirectory()) return null;
  const ext = path.extname(filePath).toLowerCase();
  securityHeaders(res);
  res.writeHead(200, {
    'Content-Type': MIME[ext] || 'application/octet-stream',
    'Content-Length': st.size,
    'Last-Modified': st.mtime.toUTCString(),
    'Cache-Control': cacheControl,
    ETag: `W/"${st.size}-${st.mtimeMs.toString(36)}"`,
  });
  if (res.req.method === 'HEAD') return res.end();
  const stream = createReadStream(filePath);
  stream.on('error', () => res.destroy());
  stream.pipe(res);
  return true;
}

const server = http.createServer(async (req, res) => {
  stats.requests += 1;
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const pathname = decodeURIComponent(url.pathname);
  try {
    if (req.method === 'GET' || req.method === 'HEAD') {
      if (pathname === '/api/health') {
        return sendJSON(res, 200, {
          ok: true,
          service: 'tools-ai',
          version: '0.3.0',
          uptimeSec: Math.round((Date.now() - stats.startedAt) / 1000),
          isolation: { crossOriginIsolatedHint: true },
          engine: engineInfo,
          model: modelMeta ? { ...modelMeta, cached: true } : { cached: false },
          stats,
        });
      }
      if (pathname === '/api/tools') {
        const tools = JSON.parse(readFileSync(path.join(ROOT, 'config', 'tools.json'), 'utf8'));
        return sendJSON(res, 200, tools);
      }
      if (pathname === '/v1/isnet-small.onnx') {
        const buf = await getModel();
        stats.modelServed += 1;
        securityHeaders(res);
        res.writeHead(200, {
          'Content-Type': 'application/octet-stream',
          'Content-Length': buf.length,
          'Cache-Control': 'public, max-age=604800, immutable',
          ETag: `W/"${manifest.model.sha256.slice(0, 16)}"`,
        });
        if (req.method === 'HEAD') return res.end();
        return res.end(buf);
      }
    }
    if (req.method === 'POST' && pathname === '/api/infer/remove-bg') {
      return await handleInfer(req, res, url);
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
    securityHeaders(res);
    res.writeHead(404, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end('<!doctype html><meta charset="utf-8"><title>404</title><body style="font:16px system-ui;padding:3rem"><h1>404</h1><p><a href="/">Tools AI</a></p>');
  } catch (err) {
    stats.errors += 1;
    console.error('[tools-ai] error:', err.message);
    const code = err.code && Number(err.code) >= 400 ? Number(err.code) : 500;
    if (!res.headersSent) sendJSON(res, code, { error: err.message || 'internal error' });
    else res.destroy();
  }
});

server.listen(PORT, HOST, () => {
  console.log(`[tools-ai] serving on http://${HOST}:${PORT} (root ${ROOT})`);
});