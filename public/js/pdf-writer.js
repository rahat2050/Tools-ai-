/* Minimal PDF 1.4 writer for JPEG-backed image pages. No external dependencies. */
const textEncoder = new TextEncoder();
const concatBytes = (parts) => {
  const total = parts.reduce((n, part) => n + part.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) { out.set(part, offset); offset += part.length; }
  return out;
};

/** Build a small, image-only PDF 1.4. JPEG data is embedded as DCT streams. */
export function buildPdfFromJpegs(pages) {
  if (!Array.isArray(pages) || pages.length < 1 || pages.length > 12) throw new Error('PDF needs 1..12 image pages');
  const objects = [];
  const addObject = (parts) => { objects.push(concatBytes(parts)); return objects.length; };
  const ascii = (text) => textEncoder.encode(text);
  addObject([ascii('<< /Type /Catalog /Pages 2 0 R >>')]);
  const kids = [];
  for (let i = 0; i < pages.length; i++) kids.push(`${3 + i * 3} 0 R`);
  addObject([ascii(`<< /Type /Pages /Count ${pages.length} /Kids [${kids.join(' ')}] >>`)]);
  for (let i = 0; i < pages.length; i++) {
    const page = pages[i];
    if (!Number.isInteger(page.width) || !Number.isInteger(page.height) || page.width < 1 || page.height < 1 || !(page.data instanceof Uint8Array) || page.data.length < 4) {
      throw new Error('Invalid JPEG page data');
    }
    const pageObject = 3 + i * 3;
    const imageObject = pageObject + 1;
    const contentObject = pageObject + 2;
    addObject([ascii(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${page.width} ${page.height}] /Resources << /XObject << /Im0 ${imageObject} 0 R >> >> /Contents ${contentObject} 0 R >>`)]);
    addObject([
      ascii(`<< /Type /XObject /Subtype /Image /Width ${page.width} /Height ${page.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${page.data.length} >>\nstream\n`),
      page.data,
      ascii('\nendstream'),
    ]);
    const content = ascii(`q\n${page.width} 0 0 ${page.height} 0 0 cm\n/Im0 Do\nQ\n`);
    addObject([ascii(`<< /Length ${content.length} >>\nstream\n`), content, ascii('endstream')]);
  }
  const parts = [new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34, 0x0a, 0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a])];
  const offsets = [0];
  let length = parts[0].length;
  for (let i = 0; i < objects.length; i++) {
    const start = ascii(`${i + 1} 0 obj\n`);
    const end = ascii('\nendobj\n');
    offsets.push(length);
    parts.push(start, objects[i], end);
    length += start.length + objects[i].length + end.length;
  }
  const xrefOffset = length;
  let xref = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets.slice(1)) xref += `${String(offset).padStart(10, '0')} 00000 n \n`;
  const trailer = `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  parts.push(ascii(xref + trailer));
  return concatBytes(parts);
}
