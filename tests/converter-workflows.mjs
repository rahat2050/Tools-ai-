import test from 'node:test';
import assert from 'node:assert/strict';
import { buildPdfFromJpegs } from '../public/js/pdf-writer.js';

const ascii = (bytes) => String.fromCharCode(...bytes);

test('image-only PDF writer emits correct binary offsets, pages and JPEG streams', () => {
  const pages = [
    { width: 32, height: 20, data: new Uint8Array([0xff, 0xd8, 0x01, 0x02, 0xff, 0xd9]) },
    { width: 16, height: 12, data: new Uint8Array([0xff, 0xd8, 0x03, 0x04, 0xff, 0xd9]) },
  ];
  const bytes = buildPdfFromJpegs(pages);
  assert.equal(ascii(bytes.subarray(0, 8)), '%PDF-1.4');
  const raw = ascii(bytes);
  assert.match(raw, /\/Type \/Pages \/Count 2/);
  assert.match(raw, /\/MediaBox \[0 0 32 20\]/);
  assert.match(raw, /\/MediaBox \[0 0 16 12\]/);
  assert.match(raw, /\/Filter \/DCTDecode \/Length 6/);
  const xrefStart = Number(raw.match(/startxref\n(\d+)\n%%EOF/)[1]);
  assert.equal(ascii(bytes.subarray(xrefStart, xrefStart + 5)), 'xref\n');
  const xref = raw.slice(xrefStart).match(/xref\n0 (\d+)\n([\s\S]*?)trailer\n/);
  const objectCount = Number(xref[1]) - 1;
  const rows = xref[2].trimEnd().split('\n').slice(1);
  assert.equal(rows.length, objectCount);
  for (let i = 0; i < objectCount; i++) {
    const offset = Number(rows[i].slice(0, 10));
    assert.equal(ascii(bytes.subarray(offset, offset + String(i + 1).length + 7)), `${i + 1} 0 obj\n`);
  }
});

test('image-only PDF writer rejects empty, excessive and malformed page lists', () => {
  assert.throws(() => buildPdfFromJpegs([]), /1\.\.12/);
  assert.throws(() => buildPdfFromJpegs(Array.from({ length: 13 }, () => ({ width: 1, height: 1, data: new Uint8Array([1]) }))), /1\.\.12/);
  assert.throws(() => buildPdfFromJpegs([{ width: 0, height: 10, data: new Uint8Array([1]) }]), /Invalid JPEG/);
});
