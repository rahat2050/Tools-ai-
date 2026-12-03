# Tools AI

Private-first AI tools served by a **zero-dependency Node server**. Today: a Background
Remover built on the quantized **ISNet-small** segmentation model, running through
**onnxruntime-web 1.31.1 (WASM)**.

Inference runs **in your browser** when the environment allows it (cross-origin isolated),
and **on the server** through the same verified model when it does not — so the tool works
everywhere, and you choose which side runs it.

```
node server.js            # http://localhost:3000
```

Requires Node ≥ 18. No npm install — the server has zero dependencies.

## What you control

| Level | Controls |
|-------|----------|
| Global | language (EN/বাংলা), theme, model caching on/off + cache clear, settings export/import/reset |
| Per tool | enable/disable the tool entirely; every parameter via a schema-driven drawer |
| Per run | run mode (auto / local WASM / server API), WASM threads, threshold, edge feather, alpha gamma, edge decontamination, background, export format + quality, output size cap, mask presets |
| Batch | queue up to 12 images, sequential inference with per-item status, one-click ZIP download |
| API | `POST /api/infer/remove-bg` (raw RGBA or PNG) for headless/batch use |

Settings live in `localStorage` only. Nothing is uploaded unless you pick Server mode.

## Layout

```
server.js               zero-dependency HTTP server: static app, model assembly, inference API
config/tools.json       tool registry + settings schema + presets (single source of truth)
public/                 static web app (dashboard, tool pages, roadmap, service worker)
public/sw.js            PWA service worker: offline shell + runtime-binary cache
public/vendor/          onnxruntime-web 1.31.1 browser bundle (wasm EP)
v1/                     versioned assets: isnet-small.onnx split in 3 parts + ORT WASM runtime + manifest.json
vendor/                   onnxruntime-web node entry + ort-common used by the server-side engine
docs/IMPROVEMENTS.md    the service improvement roadmap
```

## API

| Method | Path | Body / query | Returns |
|--------|------|--------------|---------|
| GET | `/api/health` | — | service, engine, model-cache and request stats |
| GET | `/api/tools` | — | tool registry (config/tools.json) |
| GET | `/v1/isnet-small.onnx` | — | 3-part model assembled + sha256-verified (42 MB) |
| POST | `/api/infer/remove-bg?w=&h=` | raw RGBA bytes (`w×h×4`), **or** `Content-Type: image/png` with the PNG body | `application/octet-stream`, uint16 mask `1024×1024` (value/65535 = foreground probability) |

Example (client decodes+stretches to 1024², server runs the model):

```js
const rgba = /* Uint8ClampedArray 1024*1024*4 */;
const res = await fetch('/api/infer/remove-bg?w=1024&h=1024', { method: 'POST', body: rgba });
const u16 = new Uint16Array(await res.arrayBuffer());   // mask[i]/65535
```

Server inference is serialized through a queue and capped at 40 MP per request.

## Model & runtime facts (verified by smoke test)

- `input`: float32 NCHW `[1,3,1024,1024]`, normalized to `[0,1]` (`v/255`)
- `output`: float32 `[1,1,1024,1024]`, sigmoid already applied — values in `[0,1]`
- Model is quantized (QDQ) ISNet-small; sha256 `7001d607…55c803a`, assembled from `v1/isnet-small.part0{0,1,2}`
- ORT runtime files in `v1/` are byte-identical to `onnxruntime-web@1.31.1` npm dist (sha256-checked)
- Threaded WASM build needs cross-origin isolation in the browser; the server therefore also
  ships COOP/COEP headers and the Node engine (SAB is native there) as fallback

## Roadmap

See `docs/IMPROVEMENTS.md` (canonical) and `/roadmap.html` (live page).