import test from 'node:test';
import assert from 'node:assert/strict';
import { buildPdfFromJpegs } from '../public/js/pdf-writer.js';
import { allPageNumbers, formatPageRange, normalizePageNumbers, parsePageRange, pdfRenderScale } from '../public/js/pdf-page-utils.js';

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

test('PDF page ranges parse, validate and format selected pages', () => {
  assert.deepEqual(allPageNumbers(4), [1, 2, 3, 4]);
  assert.deepEqual(parsePageRange('1-3, 5, 3', 6), [1, 2, 3, 5]);
  assert.deepEqual(parsePageRange(' 2 - 4 ', 6), [2, 3, 4]);
  assert.deepEqual(normalizePageNumbers([5, 2, 5, 1], 6), [1, 2, 5]);
  assert.equal(formatPageRange([1, 2, 3, 5, 7, 8]), '1-3, 5, 7-8');
  assert.equal(formatPageRange([]), '');
});

test('PDF page ranges reject empty, malformed and out-of-bounds selections', () => {
  for (const value of ['', ' ', '1,', '1--3', '3-1', '0', '7', 'a', '1;2']) {
    assert.equal(parsePageRange(value, 6), null, value);
  }
  assert.equal(parsePageRange('1-2', 0), null);
  assert.equal(normalizePageNumbers([1, 7], 6), null);
  assert.equal(normalizePageNumbers([1.5], 6), null);
  assert.deepEqual(normalizePageNumbers([], 6), []);
});

test('PDF raster scale avoids unrequested upscaling and retains the pixel cap', () => {
  assert.equal(pdfRenderScale(1200, 800), 1);
  assert.equal(pdfRenderScale(1200, 800, '2'), 2);
  assert.equal(pdfRenderScale(32, 20), 1);
  assert.equal(pdfRenderScale(32, 20, 2), 2);
  assert.equal(pdfRenderScale(1200, 800, Number.NaN), 1);
  assert.equal(pdfRenderScale(1200, 800, -1), 1);
  const capped = pdfRenderScale(4000, 4000, 2);
  assert.ok(capped < 1);
  assert.ok(Math.abs(capped - Math.sqrt(12_000_000 / 16_000_000)) < 1e-12);
});
