# Tools AI

Private-first image tools served by a **zero-dependency Node server**.

The app ships a catalog of browser-first tools (compress, resize, crop, adjust, filters, text, metadata, and more) plus AI-powered tools that run on verified ONNX models. Inference runs **in your browser** when the environment allows it (cross-origin isolated WASM), and **on the server** through the same verified model when it does not.

```
node server.js            # http://localhost:3000
```

Requires Node >= 18. No npm install — the server has zero runtime dependencies.

## Tools (current)

| Tool | Type | Notes |
|------|------|-------|
| Background Remover | AI (ISNet-small) | Local WASM or server API, mask controls, batch + ZIP |
| Image Upscaler | AI (ESPCN x4) | 4× super-resolution via server ONNX Runtime |
| ID Photo Maker | AI + canvas | Passport/ID ratios, plain background, print sheet |
| Face / Plate Blur | Beta | UI + API ready; place `yunet.onnx` in `/v1/` to enable detection |
| Image Compressor | Client-side | JPEG/WebP quality, max-dimension resize, approximate target-size compression |
| Grayscale Converter | Client-side | Luminance/average/desaturation/channel modes |
| Rotate / Flip | Client-side | 90° steps + horizontal/vertical flip |
| Image Resizer | Client-side | Percent/width/height/exact with aspect lock |
| Image Crop | Client-side | Draggable/resizable crop box, aspect presets (1:1, 4:3, 3:2, 16:9) |
| Color Adjust | Client-side | Brightness/contrast/saturation/hue |
| Image Filters | Client-side | Sepia, invert, grayscale, blur, sharpen, emboss |
| Text Overlay | Client-side | Font/color/position/stroke/opacity |
| Border / Frame | Client-side | Color, width, rounded corners, inner border |
| Image Metadata | Client-side | EXIF/metadata reader, JSON copy/export, GPS warning, and metadata-stripped download |

The full, configurable registry lives in `config/tools.json` (single source of truth for the dashboard, settings schema, and tool metadata).

## What you control

| Level | Controls |
|-------|----------|
| Global | Language (EN/বাংলা), theme, model caching on/off + cache clear, telemetry opt-in, settings export/import/reset, encrypted local account/backup |
| Per tool | Enable/disable, schema-driven settings, presets (where available) |
| Per run | Tool-specific parameters (quality, format, dimensions, mask controls, run mode, etc.) |
| API | Server inference endpoints for AI tools (see below) |

Settings live in `localStorage` only. Images stay local unless you choose a server-backed mode/endpoint.

## API

| Method | Path | Body / query | Returns |
|--------|------|--------------|---------|
| GET | `/api/health` | — | service, engine, model-cache and request stats |
| GET | `/api/tools` | — | tool registry (`config/tools.json`) |
| GET | `/v1/isnet-small.onnx` | — | 3-part model assembled + sha256-verified (42 MB) |
| POST | `/api/infer/remove-bg?w=&h=` | raw RGBA bytes (`w×h×4`) or `image/png`, or JSON `{"url":"https://..."}` | `application/octet-stream`, uint16 mask `1024×1024` (`value/65535 = foreground probability`) |
| POST | `/api/infer/remove-bg/batch` | JSON items (`url` or `png`) | ZIP of cutouts |
| POST | `/api/infer/upscale` | image/png or JSON `{"url":"https://..."}` | upscaled PNG |
| POST | `/api/fetch-image` | JSON `{"url":"https://..."}` (SSRF-guarded) | image bytes |

Example (remove-bg, RGBA input):

```js
const rgba = /* Uint8ClampedArray 1024*1024*4 */;
const res = await fetch('/api/infer/remove-bg?w=1024&h=1024', { method: 'POST', body: rgba });
const u16 = new Uint16Array(await res.arrayBuffer()); // mask[i] / 65535
```

Server inference is serialized through a queue and capped by request/image limits.

## Layout

```
server.js               zero-dependency HTTP server: static app, model assembly, inference API
config/tools.json       tool registry + settings schema + presets (single source of truth)
public/                 static web app (dashboard, tool pages, roadmap, service worker)
public/js/tool-common.js shared status/progress/toast/clipboard/download helpers
public/sw.js            PWA service worker: offline shell + runtime-binary cache
public/vendor/          onnxruntime-web 1.31.1 browser bundle (wasm EP)
v1/                     versioned assets: isnet-small.onnx split in 3 parts + ESPCN x4 + ORT WASM runtime + manifest.json
vendor/                 onnxruntime-web node entry + ort-common used by server-side engine
scripts/validate.mjs    zero-dependency config, locale, and static consistency checks
scripts/smoke.mjs       model/inference smoke test
docs/IMPROVEMENTS.md    service improvement roadmap (canonical)
```

## Model & runtime facts

- `isnet-small`: input float32 NCHW `[1,3,1024,1024]` normalized to `[0,1]` (`v/255`); output float32 `[1,1,1024,1024]`, sigmoid already applied (values in `[0,1]`).
- ISNet-small is quantized (QDQ); sha256 `7001d607…55c803a`, assembled from `v1/isnet-small.part00/01/02`.
- ORT runtime files in `v1/` are byte-identical to `onnxruntime-web@1.31.1` npm dist (sha256-checked).
- Threaded WASM needs cross-origin isolation in the browser; the server ships COOP/COEP headers and a Node WASM engine fallback.

## Development

```bash
node --check server.js
node --check scripts/smoke.mjs
node --check scripts/validate.mjs
for f in public/js/*.js public/sw.js; do node --check "$f"; done
node scripts/validate.mjs
node scripts/smoke.mjs
```

CI runs the same checks on every push (`.github/workflows/ci.yml`).

## Roadmap

See `docs/IMPROVEMENTS.md` (canonical) and `/roadmap.html` (live page).
