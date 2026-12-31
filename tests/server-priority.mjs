import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import http from 'node:http';
import { deflateSync } from 'node:zlib';
import { once } from 'node:events';

async function runServer(key, origin = '', extraEnv = {}) {
  const listener = createServer();
  listener.listen(0, '127.0.0.1');
  await once(listener, 'listening');
  const port = listener.address().port;
  await new Promise(resolve => listener.close(resolve));
  const env = { ...process.env, PORT: String(port), TOOLS_AI_ADMIN_KEY: key, ADMIN_KEY: '', PUBLIC_ORIGIN: origin, TOOLS_AI_MAX_IMAGE_PIXELS: '16000000', TOOLS_AI_MAX_INFER_REQUESTS: '1', ...extraEnv };
  const child = spawn(process.execPath, ['server.js'], { env, stdio: ['ignore', 'pipe', 'pipe'] });
  const url = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 60; i++) {
    if (child.exitCode !== null) throw new Error('Test server exited early');
    try { if ((await fetch(`${url}/api/health`)).ok) return { child, url }; } catch {}
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  child.kill();
  throw new Error('Test server did not start');
}
async function stop(child) {
  if (child.exitCode === null) {
    child.kill('SIGTERM');
    await once(child, 'exit');
  }
}

test('face-blur validation route returns a bounded no-store PNG and plugin writes stay disabled without a key', async () => {
  const { child, url } = await runServer('');
  try {
    const blur = await fetch(`${url}/api/infer/face-blur?w=2&h=2&faces=1&plates=0`, {
      method: 'POST',
      headers: { 'content-type': 'application/octet-stream' },
      body: new Uint8Array(16),
    });
    assert.equal(blur.status, 200, await blur.clone().text());
    assert.match(blur.headers.get('content-type'), /image\/png/);
    assert.equal(blur.headers.get('cache-control'), 'no-store');
    assert.equal(blur.headers.get('x-blur-regions'), '0');
    assert.ok((await blur.arrayBuffer()).byteLength > 8);
    const plugin = await fetch(`${url}/api/plugins/register`, { method: 'POST', body: '{}' });
    assert.equal(plugin.status, 403);
  } finally { await stop(child); }
});

test('plugin key is required and untrusted forwarded headers cannot bypass rate limit', async () => {
  const { child, url } = await runServer('test-operator-key');
  try {
    const request = (key, ip) => fetch(`${url}/api/plugins/register`, {
      method: 'POST', headers: { 'x-admin-key': key, 'x-forwarded-for': ip }, body: '{}',
    });
    assert.equal((await request('wrong', '1.1.1.1')).status, 403);
    // Correct authentication reaches validation rather than mutating any plugin.
    assert.equal((await request('test-operator-key', '2.2.2.2')).status, 400);
    for (let i = 0; i < 8; i++) await request('wrong', `192.0.2.${i + 1}`);
    assert.equal((await request('wrong', '203.0.113.100')).status, 429);
  } finally { await stop(child); }
});

test('routes distinguish missing resources and methods, serve WASM and use a configured canonical origin', async () => {
  const { child, url } = await runServer('', 'https://tools.example.org');
  try {
    assert.equal((await fetch(`${url}/api/unknown`)).status, 404);
    const apiDocs = await fetch(`${url}/api/docs`);
    assert.equal(apiDocs.status, 200);
    assert.match(apiDocs.headers.get('content-type'), /text\/html/);
    const openapi = await (await fetch(`${url}/openapi.json`)).json();
    assert.equal(openapi.openapi, '3.1.0');
    assert.ok(openapi.paths['/api/infer/remove-bg']);
    assert.equal(openapi.paths['/api/infer/face-blur'].post.deprecated, true);
    assert.equal((await fetch(`${url}/api/health`, { headers: { host: '[' } })).status, 200);
    assert.equal((await fetch(`${url}/%zz`)).status, 400);
    assert.equal((await fetch(`${url}/api/health`)).status, 200);
    const tools = await (await fetch(`${url}/api/tools`)).json();
    assert.equal(tools.tools.find(tool => tool.id === 'face-blur')?.status, 'planned');
    const wrongMethod = await fetch(`${url}/api/health`, { method: 'POST' });
    assert.equal(wrongMethod.status, 405);
    assert.match(wrongMethod.headers.get('allow'), /GET/);
    const wasm = await fetch(`${url}/v1/ort-wasm-simd-threaded.wasm`, { method: 'HEAD' });
    assert.equal(wasm.status, 200);
    assert.equal(wasm.headers.get('content-type'), 'application/wasm');
    const faceModel = await fetch(`${url}/v1/yunet.onnx`, { method: 'HEAD' });
    assert.equal(faceModel.status, 200);
    assert.equal(Number(faceModel.headers.get('content-length')), 232589);
    const plateModel = await fetch(`${url}/v1/lpd_yunet.onnx`, { method: 'HEAD' });
    assert.equal(plateModel.status, 200);
    assert.equal(Number(plateModel.headers.get('content-length')), 4146213);
    assert.equal((await fetch(`${url}/v1/does-not-exist.wasm`)).status, 404);
    const robots = await (await fetch(`${url}/robots.txt`)).text();
    assert.match(robots, /https:\/\/tools\.example\.org\/sitemap\.xml/);
    const sitemap = await (await fetch(`${url}/sitemap.xml`, { headers: { host: 'attacker.invalid' } })).text();
    assert.match(sitemap, /https:\/\/tools\.example\.org\/privacy\.html/);
    assert.match(sitemap, /https:\/\/tools\.example\.org\/faq\.html/);
    assert.match(sitemap, /https:\/\/tools\.example\.org\/about\.html/);
    assert.match(sitemap, /https:\/\/tools\.example\.org\/api-docs\.html/);
    assert.match(sitemap, /https:\/\/tools\.example\.org\/tools\/crop\.html/);
    assert.doesNotMatch(sitemap, /https:\/\/tools\.example\.org\/tools\/face-blur\.html/);
    assert.doesNotMatch(sitemap, /attacker\.invalid/);
  } finally { await stop(child); }
});

test('without a canonical origin no fake sitemap URL is advertised', async () => {
  const { child, url } = await runServer('');
  try {
    assert.equal((await fetch(`${url}/sitemap.xml`)).status, 503);
    assert.doesNotMatch(await (await fetch(`${url}/robots.txt`)).text(), /Sitemap:/);
  } finally { await stop(child); }
});

test('downscaleRgba blends colour and alpha channels at the output pixel centre', async () => {
  const { downscaleRgba } = await import('../server.js');
  const input = Buffer.from([
    0, 10, 20, 0,   100, 110, 120, 255,
    200, 210, 220, 128,  50, 60, 70, 64,
  ]);
  const result = downscaleRgba(input, 2, 2, 2);
  assert.deepEqual([result.w, result.h], [1, 1]);
  assert.deepEqual([...result.rgba], [88, 98, 108, 112]);
});

test('real server inference accepts prepared PNG and correctly sized RGBA', { timeout: 120_000 }, async () => {
  const { encodePNG, decodePNG } = await import('../server.js');
  const { child, url } = await runServer('');
  try {
    const width = 12, height = 8;
    const pixels = Buffer.alloc(width * height * 4);
    for (let i = 0; i < pixels.length; i += 4) {
      pixels[i] = 180; pixels[i + 1] = 90; pixels[i + 2] = 60; pixels[i + 3] = 255;
    }
    pixels[3] = 0;
    const up = await fetch(`${url}/api/infer/upscale`, {
      method: 'POST', headers: { 'content-type': 'image/png' }, body: encodePNG(width, height, pixels),
    });
    assert.equal(up.status, 200, await up.clone().text());
    assert.match(up.headers.get('content-type'), /image\/png/);
    assert.equal(up.headers.get('x-upscale-width'), String(width * 4));
    assert.equal(up.headers.get('x-upscale-height'), String(height * 4));
    const decoded = decodePNG(Buffer.from(await up.arrayBuffer()));
    assert.equal(decoded.rgba[3], 0, 'alpha is preserved');
    assert.notEqual(decoded.rgba[0], decoded.rgba[1], 'colour is not discarded');
    const up2 = await fetch(`${url}/api/infer/upscale?scale=2`, {
      method: 'POST', headers: { 'content-type': 'image/png' }, body: encodePNG(width, height, pixels),
    });
    assert.equal(up2.status, 200, await up2.clone().text());
    assert.equal(up2.headers.get('x-upscale-width'), String(width * 2));
    assert.equal(up2.headers.get('x-upscale-height'), String(height * 2));
    const decoded2 = decodePNG(Buffer.from(await up2.arrayBuffer()));
    assert.deepEqual([decoded2.w, decoded2.h], [width * 2, height * 2]);
    assert.equal(decoded2.rgba[3], 0, '2× mode preserves alpha');
    const invalidScale = await fetch(`${url}/api/infer/upscale?scale=3`, {
      method: 'POST', headers: { 'content-type': 'image/png' }, body: encodePNG(width, height, pixels),
    });
    assert.equal(invalidScale.status, 400);
    const cutout = await fetch(`${url}/api/infer/remove-bg?w=${width}&h=${height}&matting=1&decontaminate=1`, {
      method: 'POST', headers: { 'content-type': 'application/octet-stream' }, body: pixels,
    });
    assert.equal(cutout.status, 200, await cutout.clone().text());
    assert.match(cutout.headers.get('content-type'), /image\/png/);
    const cutoutBytes = Buffer.from(await cutout.arrayBuffer());
    assert.ok(cutoutBytes.byteLength > 8);
    assert.equal(decodePNG(cutoutBytes).rgba[3], 0, 'transparent input remains transparent');
  } finally { await stop(child); }
});

test('remote image fetching blocks local addresses unless explicitly enabled for testing', async () => {
  const { fetchImageBytes, isPrivateIP } = await import('../server.js');
  const fixture = http.createServer((req, res) => {
    if (req.url === '/redirect') { res.writeHead(302, { location: '/image' }); res.end(); return; }
    res.writeHead(200, { 'content-type': 'image/png' }); res.end('image');
  });
  fixture.listen(0, '127.0.0.1');
  await once(fixture, 'listening');
  const url = `http://127.0.0.1:${fixture.address().port}/redirect`;
  const old = process.env.TOOLS_AI_ALLOW_PRIVATE_FETCH;
  try {
    process.env.TOOLS_AI_ALLOW_PRIVATE_FETCH = '0';
    await assert.rejects(fetchImageBytes(url), /private\/reserved/);
    assert.equal(isPrivateIP('198.18.0.1'), true);
    assert.equal(isPrivateIP('::ffff:127.0.0.1'), true);
    assert.equal(isPrivateIP('::2'), true);
    process.env.TOOLS_AI_ALLOW_PRIVATE_FETCH = '1';
    const result = await fetchImageBytes(url);
    assert.equal(result.ct, 'image/png');
    assert.equal(result.buf.toString(), 'image');
  } finally {
    if (old === undefined) delete process.env.TOOLS_AI_ALLOW_PRIVATE_FETCH;
    else process.env.TOOLS_AI_ALLOW_PRIVATE_FETCH = old;
    await new Promise(resolve => fixture.close(resolve));
  }
});

test('privacy detector post-processing and blur preserve bounds and alpha', async () => {
  const { faceRegionsFromOutputs, plateRegionsFromOutputs, blurPrivacyRegions } = await import('../server.js');
  const faceOutputs = {};
  for (const stride of [8, 16, 32]) {
    const count = (640 / stride) ** 2;
    faceOutputs[`cls_${stride}`] = { data: new Float32Array(count) };
    faceOutputs[`obj_${stride}`] = { data: new Float32Array(count) };
    faceOutputs[`bbox_${stride}`] = { data: new Float32Array(count * 4) };
  }
  faceOutputs.cls_8.data[0] = 1;
  faceOutputs.obj_8.data[0] = 1;
  faceOutputs.bbox_8.data.set([4, 4, 3, 3]);
  const faces = faceRegionsFromOutputs(faceOutputs, 640, 640, 640, 640, 1, 0.6);
  assert.equal(faces.length, 1);
  assert.equal(faces[0].type, 'face');
  assert.ok(faces[0].w > 100 && faces[0].h > 100);

  const n = 4385;
  const loc = { data: new Float32Array(n * 14) };
  const conf = { data: new Float32Array(n * 2) };
  const iou = { data: new Float32Array(n) };
  conf.data[1] = 1; iou.data[0] = 1;
  loc.data.set([0, 0, 0, 0, 0, 0, 4, 4, 0, 0, 0, 4, 4, 0]);
  const plates = plateRegionsFromOutputs({ loc, conf, iou }, 640, 480, 0.8);
  assert.equal(plates.length, 1);
  assert.equal(plates[0].type, 'plate');

  const rgba = Buffer.alloc(9 * 9 * 4);
  for (let y = 0; y < 9; y++) for (let x = 0; x < 9; x++) {
    const i = (y * 9 + x) * 4;
    rgba[i] = x * 28; rgba[i + 1] = y * 28; rgba[i + 2] = 20; rgba[i + 3] = (x + y) % 2 ? 64 : 192;
  }
  const blurred = blurPrivacyRegions(rgba, 9, 9, [{ type: 'face', x: 2, y: 2, w: 5, h: 5, score: 1 }], 20);
  assert.notDeepEqual(blurred, rgba);
  for (let i = 3; i < blurred.length; i += 4) assert.equal(blurred[i], rgba[i]);
});

test('compositing preserves original alpha and correctly samples native tiled masks', async () => {
  const { compositeRGBA, maskDimensions } = await import('../server.js');
  const rgba = Buffer.from([30,40,50,255, 60,70,80,128, 90,100,110,0, 120,130,140,255]);
  const settings = { threshold: 0.5, feather: 0.08, gamma: 1, matting: false, decontaminate: false };
  const out = compositeRGBA({ w: 2, h: 2, rgba }, Float32Array.from([1,1,1,0]), settings, { width: 2, height: 2 });
  assert.deepEqual([out[3],out[7],out[11],out[15]], [255,128,0,0]);
  assert.deepEqual(maskDimensions(1024,1024), { width: 1024, height: 1024 });
  assert.deepEqual(maskDimensions(4001,10000), { width: 4001, height: 10000 });
  assert.throws(() => compositeRGBA({w:2,h:2,rgba},Float32Array.from([1,1,1,1]),{...settings,matting:true},{width:2,height:2}), /Matting is not supported/);
  const tiny = compositeRGBA({w:1,h:1,rgba:Buffer.from([200,100,50,255])},Float32Array.of(.5),{...settings,decontaminate:true},{width:1,height:1});
  assert.ok(tiny[0] > 0 && tiny[3] > 0);
});

test('pixel limit, oversized bodies and inference admission return explicit errors', async () => {
  const { child, url } = await runServer('');
  let slow;
  try {
    const oversizedImage = await fetch(`${url}/api/infer/remove-bg?w=4001&h=4000`, { method: 'POST' });
    assert.equal(oversizedImage.status, 400);
    assert.match((await oversizedImage.json()).error, /16000000/);
    const oversizedBody = await new Promise((resolve, reject) => {
      const req = http.request(url + '/api/infer/upscale', { method:'POST', headers:{ 'content-type':'image/png', 'content-length':String(70 * 1024 * 1024) } }, res => { res.resume(); resolve(res.statusCode); req.destroy(); });
      req.on('error', error => { if (error.code !== 'ECONNRESET') reject(error); });
      req.flushHeaders();
    });
    assert.equal(oversizedBody, 413);
    slow = http.request(url + '/api/infer/remove-bg?w=1&h=1', { method:'POST', headers:{ 'content-type':'application/octet-stream', 'content-length':'4' } });
    slow.on('error', () => {});
    slow.write(Buffer.from([1]));
    await new Promise(resolve => setTimeout(resolve,100));
    const busy = await fetch(url + '/api/infer/upscale', { method:'POST', body:'x' });
    assert.equal(busy.status,503);
    assert.equal(busy.headers.get('retry-after'),'5');
    slow.destroy();
    await new Promise(resolve => setTimeout(resolve,100));
    const after = await fetch(url + '/api/infer/remove-bg?w=0&h=0', { method:'POST' });
    assert.equal(after.status,400, 'aborted upload releases admission slot');
  } finally { slow?.destroy(); await stop(child); }
});

test('slow uploads time out and release the inference slot', async () => {
  const { child, url } = await runServer('', '', { TOOLS_AI_UPLOAD_TIMEOUT_MS:'200' });
  try {
    const status = await new Promise((resolve, reject) => {
      const req = http.request(url + '/api/infer/remove-bg?w=1&h=1', { method:'POST', headers:{ 'content-type':'application/octet-stream', 'content-length':'4' } }, res => { res.resume(); resolve(res.statusCode); req.destroy(); });
      req.on('error', error => { if (error.code !== 'ECONNRESET') reject(error); });
      req.write(Buffer.from([1]));
    });
    assert.equal(status,408);
    const after = await fetch(url + '/api/infer/remove-bg?w=0&h=0', { method:'POST' });
    assert.equal(after.status,400);
  } finally { await stop(child); }
});

test('server batch bounds aggregate output pixels and reports skipped items', { timeout: 90000 }, async () => {
  const { encodePNG } = await import('../server.js');
  const { child, url } = await runServer('', '', { TOOLS_AI_MAX_BATCH_PIXELS:'4' });
  try {
    const png = encodePNG(2, 2, Buffer.alloc(16, 255)).toString('base64');
    const response = await fetch(`${url}/api/infer/remove-bg/batch`, {
      method:'POST', headers:{'content-type':'application/json'},
      body:JSON.stringify({items:[{name:'one',png},{name:'two',png}]}),
    });
    assert.equal(response.status, 200, await response.clone().text());
    assert.match(response.headers.get('content-type'), /application\/zip/);
    const data = Buffer.from(await response.arrayBuffer());
    assert.ok(data.includes(Buffer.from('01-one.png')));
    assert.ok(data.includes(Buffer.from('errors.json')));
    assert.ok(data.includes(Buffer.from('batch cumulative pixel limit exceeded (4)')));
    assert.ok(!data.includes(Buffer.from('02-two.png')));
  } finally { await stop(child); }
});


test('malformed and oversized PNG payloads fail through the public API without killing the server', async () => {
  const { child, url } = await runServer('');
  try {
    const chunk = (type, body) => {
      const head = Buffer.alloc(8); head.writeUInt32BE(body.length); head.write(type,4);
      return Buffer.concat([head,body,Buffer.alloc(4)]);
    };
    const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(1,0); ihdr.writeUInt32BE(1,4); ihdr[8] = 8; ihdr[9] = 6;
    const bomb = Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]), chunk('IHDR',ihdr), chunk('IDAT',deflateSync(Buffer.alloc(1024*1024))),chunk('IEND',Buffer.alloc(0))]);
    const response = await fetch(`${url}/api/infer/upscale`, { method:'POST', headers:{'content-type':'image/png'}, body:bomb });
    assert.equal(response.status,400);
    assert.match((await response.json()).error, /oversized PNG/);
    assert.equal((await fetch(`${url}/api/health`)).status,200);
  } finally { await stop(child); }
});

test('remote fetch has one deadline across redirects and aborts upstream on client disconnect', { timeout:30000 }, async () => {
  const started = [];
  const closed = [];
  const fixture = http.createServer((req, res) => {
    if (req.url === '/slow') {
      res.writeHead(200, { 'content-type':'image/png' });
      res.write('partial');
      const resolveStarted = started.shift();
      if (resolveStarted) resolveStarted();
      res.once('close', () => { const resolveClosed = closed.shift(); if (resolveClosed) resolveClosed(); });
      return;
    }
    const timer = setTimeout(() => {
      if (req.url === '/hop0') { res.writeHead(302, { location:'/hop1' }); res.end(); }
      else { res.writeHead(200, { 'content-type':'image/png' }); res.end('image'); }
    }, 140);
    res.on('close', () => clearTimeout(timer));
  });
  fixture.listen(0, '127.0.0.1'); await once(fixture, 'listening');
  const fixtureUrl = `http://127.0.0.1:${fixture.address().port}`;
  const { child, url } = await runServer('', '', { TOOLS_AI_ALLOW_PRIVATE_FETCH:'1', TOOLS_AI_FETCH_TIMEOUT_MS:'220' });
  const withDeadline = promise => Promise.race([promise, new Promise((_, reject) => { const timer = setTimeout(() => reject(new Error('upstream not closed promptly')), 3000); timer.unref(); })]);
  try {
    const response = await fetch(`${url}/api/fetch-image`, { method:'POST', headers:{'content-type':'application/json'}, body:JSON.stringify({url:fixtureUrl+'/hop0'}) });
    assert.equal(response.status,504);
    assert.match((await response.json()).error,/fetch timed out/);
    for (const endpoint of ['/api/infer/remove-bg','/api/fetch-image']) {
      const began = new Promise(resolve => started.push(resolve));
      const ended = new Promise(resolve => closed.push(resolve));
      const req = http.request(url + endpoint, { method:'POST', headers:{'content-type':'application/json'} });
      req.on('error', () => {});
      req.end(JSON.stringify({url:fixtureUrl+'/slow'}));
      await withDeadline(began);
      req.destroy();
      await withDeadline(ended);
      if (endpoint.includes('/infer/')) {
        await new Promise(resolve => setTimeout(resolve, 30));
        const after = await fetch(`${url}/api/infer/remove-bg?w=0&h=0`, { method:'POST' });
        assert.equal(after.status,400,'disconnect releases the inference slot');
      }
    }
  } finally {
    await stop(child);
    await new Promise(resolve => fixture.close(resolve));
  }
});
