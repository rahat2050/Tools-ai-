import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import { parseMetadata } from '../public/js/metadata-parser.js';

function tiff(le) {
  const b = Buffer.alloc(120); b.write(le ? 'II' : 'MM');
  const u16 = (v, p) => le ? b.writeUInt16LE(v, p) : b.writeUInt16BE(v, p);
  const u32 = (v, p) => le ? b.writeUInt32LE(v, p) : b.writeUInt32BE(v, p);
  u16(42, 2); u32(8, 4); u16(3, 8);
  const entry = (p, tag, type, count) => { u16(tag, p); u16(type, p + 2); u32(count, p + 4); };
  entry(10, 0x112, 3, 1); u16(6, 18);
  entry(22, 0x10f, 2, 6); u32(104, 30); b.write('Canon\0', 104);
  entry(34, 0x8825, 4, 1); u32(50, 42);
  u16(2, 50); entry(52, 1, 2, 2); b.write('S\0', 60);
  entry(64, 2, 5, 3); u32(80, 72);
  [23, 1, 30, 1, 15, 1].forEach((v, i) => u32(v, 80 + i * 4));
  return b;
}
function jpeg(exif) {
  const payload = Buffer.concat([Buffer.from('Exif\0\0', 'binary'), exif]);
  const seg = Buffer.alloc(4); seg.writeUInt16BE(0xffe1); seg.writeUInt16BE(payload.length + 2, 2);
  return Buffer.concat([Buffer.from([0xff,0xd8]), seg, payload, Buffer.from([0xff,0xc0,0,7,8,0,7,0,9,0xff,0xd9])]);
}
function chunk(type, data, le = false) {
  const h = Buffer.alloc(8); if (le) { h.write(type); h.writeUInt32LE(data.length,4); } else { h.writeUInt32BE(data.length); h.write(type,4); }
  return Buffer.concat([h,data,Buffer.alloc(le ? data.length % 2 : 4)]);
}
function webp(...chunks) {
  const body = Buffer.concat([Buffer.from('WEBP'), ...chunks]); const h = Buffer.alloc(8); h.write('RIFF'); h.writeUInt32LE(body.length,4); return Buffer.concat([h,body]);
}

test('JPEG EXIF reads both byte orders, inline values, offsets and GPS rationals', () => {
  for (const le of [true,false]) {
    const m = parseMetadata(jpeg(tiff(le)), 'test.jpg', 'image/jpeg');
    assert.equal(m.width,9); assert.equal(m.height,7); assert.equal(m.exif.Orientation,6);
    assert.equal(m.exif.Make,'Canon'); assert.equal(m.gps.GPSLatitudeRef,'S');
    assert.deepEqual(m.gps.GPSLatitude,[23,30,15]); assert.deepEqual(m.warnings,[]);
  }
});

test('PNG eXIf/text and WebP chunk types, lengths and all frame dimensions', () => {
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(17); ihdr.writeUInt32BE(19,4);
  const png = Buffer.concat([Buffer.from('\x89PNG\r\n\x1a\n','binary'), chunk('IHDR',ihdr),chunk('eXIf',tiff(true)),chunk('tEXt',Buffer.from('Author\0Tester')),chunk('zTXt',Buffer.from('Secret\0\x00\xff','binary')),chunk('IEND',Buffer.alloc(0))]);
  const p = parseMetadata(png); assert.equal(p.width,17); assert.equal(p.height,19); assert.equal(p.other.Author,'Tester'); assert.equal(p.other.Secret,undefined); assert.equal(p.exif.Make,'Canon'); assert.ok(p.warnings.length);
  const x = Buffer.alloc(10); x[4] = 9; x[7] = 19;
  const m = parseMetadata(webp(chunk('VP8X',x,true),chunk('EXIF',tiff(false),true)));
  assert.equal(m.width,10); assert.equal(m.height,20); assert.equal(m.gps.GPSLatitudeRef,'S');
  const lossy = Buffer.from([0,0,0,0x9d,1,0x2a,0x2c,1,0x90,1]);
  const l = parseMetadata(webp(chunk('VP8 ',lossy,true))); assert.equal(l.width,300); assert.equal(l.height,400);
  const lossless = Buffer.alloc(5); lossless[0] = 0x2f; lossless.writeUInt32LE((399 << 14) | 299,1);
  const ll = parseMetadata(webp(chunk('VP8L',lossless,true))); assert.equal(ll.width,300); assert.equal(ll.height,400);
});

test('malformed metadata is bounded and reports warnings instead of invented values', () => {
  const broken = tiff(true); broken.writeUInt32LE(999999,30);
  assert.match(parseMetadata(jpeg(broken)).warnings.join(' '),/EXIF/);
  assert.throws(() => parseMetadata(Buffer.from('not an image')),/Unsupported/);
  const x = Buffer.alloc(8); x.write('VP8X'); x.writeUInt32LE(9999,4);
  assert.match(parseMetadata(webp(x)).warnings.join(' '),/length/);
  const cycle = tiff(true); cycle.writeUInt32LE(8,42);
  assert.match(parseMetadata(jpeg(cycle)).warnings.join(' '),/Cyclic/);
});

test('metadata parser bounds repeated chunks, field count and large text values', () => {
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(1); ihdr.writeUInt32BE(1,4);
  const header = Buffer.from('\x89PNG\r\n\x1a\n','binary');
  const fields = Array.from({length:130}, (_,i) => chunk('tEXt', Buffer.from(`k${i}\0value`)));
  fields[0] = chunk('tEXt', Buffer.concat([Buffer.from('k0\0'),Buffer.alloc(6000,65)]));
  const parsed = parseMetadata(Buffer.concat([header,chunk('IHDR',ihdr),...fields,chunk('IEND',Buffer.alloc(0))]));
  assert.equal(Object.keys(parsed.other).length,128);
  assert.equal(parsed.other.k0.length,4096);
  assert.match(parsed.warnings.join(' '),/truncated/);
  assert.match(parsed.warnings.join(' '),/Additional PNG text fields/);
  const repetitive = parseMetadata(Buffer.concat([header,chunk('IHDR',ihdr),...Array.from({length:4100},()=>chunk('zTXt',Buffer.alloc(0))),chunk('IEND',Buffer.alloc(0))]));
  assert.match(repetitive.warnings.join(' '),/segment limit/);
  assert.ok(repetitive.warnings.length < 5, 'repeated warnings are deduplicated');
  const long = Buffer.alloc(26 + 5000,65); long.write('II'); long.writeUInt16LE(42,2); long.writeUInt32LE(8,4); long.writeUInt16LE(1,8);
  long.writeUInt16LE(0x010f,10); long.writeUInt16LE(2,12); long.writeUInt32LE(5000,14); long.writeUInt32LE(26,18); long.writeUInt32LE(0,22);
  const exif = parseMetadata(jpeg(long));
  assert.equal(exif.exif.Make.length,4096);
  assert.match(exif.warnings.join(' '),/EXIF values were truncated/);
});

test('metadata UI handles single errors, mixed batches, caps and repeated selection', async () => {
  const dom = new JSDOM(readFileSync(new URL('../public/tools/metadata.html',import.meta.url),'utf8'),{url:'http://localhost/'});
  const win = dom.window, originals = new Map();
  const set = (k,v) => { originals.set(k,Object.getOwnPropertyDescriptor(globalThis,k)); Object.defineProperty(globalThis,k,{value:v,configurable:true,writable:true}); };
  try {
    for (const k of ['window','document','location','localStorage','navigator','HTMLElement','Element','Event','Blob','File']) set(k,k === 'window' ? win : win[k]);
    const registry = JSON.parse(readFileSync(new URL('../config/tools.json',import.meta.url)));
    set('fetch',async () => ({ok:true,json:async () => registry}));
    await import('../public/js/metadata.js?test-workflow');
    const wait = () => new Promise(resolve => setTimeout(resolve,30)); await wait();
    const good = {name:'good.jpg',type:'image/jpeg',arrayBuffer:async () => jpeg(tiff(true))};
    const bad = {name:'bad.jpg',type:'image/jpeg',arrayBuffer:async () => { throw new Error('read failed'); }};
    const input = document.getElementById('fileInput');
    function upload(files) { Object.defineProperty(input,'files',{value:files,configurable:true}); input.dispatchEvent(new win.Event('change')); }
    upload([bad]); await wait(); assert.match(document.getElementById('toasts').textContent,/read failed/);
    upload([good]); await wait(); assert.match(document.getElementById('exifGrid').textContent,/Canon/); assert.equal(document.getElementById('workspace').classList.contains('hidden'),false);
    upload([bad,...Array(12).fill(good)]); await wait();
    assert.equal(document.querySelectorAll('.batch-item').length,12); assert.match(document.getElementById('batchGrid').textContent,/read failed/);
    assert.match(document.getElementById('toasts').textContent,/first 12/);
    assert.equal(document.getElementById('batchZipBtn').classList.contains('hidden'),false);
    assert.equal(document.getElementById('dropzone').classList.contains('hidden'),false);
    let readLarge = false;
    const large = {name:'huge.jpg', type:'image/jpeg', size:64 * 1024 * 1024 + 1, arrayBuffer:async () => { readLarge = true; throw new Error('must not read'); }};
    upload([large, good]); await wait();
    assert.equal(readLarge,false, 'oversized files are refused before allocating an ArrayBuffer');
    assert.match(document.getElementById('batchGrid').textContent,/64 MiB/);
    assert.equal(document.querySelectorAll('.batch-item').length,2);
    assert.equal(document.getElementById('batchZipBtn').classList.contains('hidden'),false);
  } finally { dom.window.close(); for (const [k,d] of originals) { if (d) Object.defineProperty(globalThis,k,d); else delete globalThis[k]; } }
});
