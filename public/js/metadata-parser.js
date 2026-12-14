/* Bounded, best-effort metadata reader. It is not a guarantee that a file is free
   of private data: unknown tags, compressed text and vendor extensions can exist. */
const MAX_SEGMENTS = 4096;
const MAX_EXIF_BLOCKS = 8;
const MAX_TEXT_FIELDS = 128;
const MAX_TEXT_LENGTH = 4096;
const MAX_WARNINGS = 32;
function warn(meta, message) {
  if (meta.warnings.includes(message)) return;
  if (meta.warnings.length < MAX_WARNINGS) meta.warnings.push(message);
  else if (meta.warnings.length === MAX_WARNINGS) meta.warnings.push('Additional metadata warnings were suppressed');
}
const EXIF_TAGS = {
  0x0100: 'ImageWidth', 0x0101: 'ImageHeight', 0x0102: 'BitsPerSample', 0x0103: 'Compression',
  0x010F: 'Make', 0x0110: 'Model', 0x829A: 'ExposureTime', 0x829D: 'FNumber', 0x8827: 'ISOSpeedRatings', 0x9003: 'DateTimeOriginal', 0x9004: 'DateTimeDigitized',
  0x0106: 'PhotometricInterpretation', 0x0112: 'Orientation', 0x0115: 'SamplesPerPixel',
  0x0116: 'RowsPerStrip', 0x0117: 'StripByteCounts', 0x0118: 'MinSampleValue', 0x0119: 'MaxSampleValue',
  0x011A: 'XResolution', 0x011B: 'YResolution', 0x011C: 'PlanarConfiguration', 0x0128: 'Unit',
  0x0131: 'Software', 0x0132: 'DateTime', 0x013B: 'Artist', 0x013E: 'WhitePoint', 0x013F: 'PrimaryChromaticities',
  0x0201: 'JPEGInterchangeFormat', 0x0202: 'JPEGInterchangeFormatLength',
  0x8298: 'Copyright', 0x8769: 'ExifOffset', 0x8825: 'GPSOffset',
  0x9000: 'ExifVersion', 0x9093: 'OriginDateTime', 0x9201: 'ShutterSpeedValue', 0x9202: 'ApertureValue',
  0x9203: 'BrightnessValue', 0x9204: 'ExposureBias', 0x9209: 'Flash', 0x920A: 'FocalLength',
  0x927C: 'MakerNote', 0x9290: 'SubSecTime', 0x9291: 'SubSecTimeOriginal', 0x9292: 'SubSecTimeDigitized',
  0xA000: 'FlashpixVersion', 0xA001: 'ColorSpace', 0xA002: 'PixelXDimension', 0xA003: 'PixelYDimension',
  0xA004: 'RelatedSoundFile', 0xA005: 'InteropOffset', 0xA20B: 'FlashEnergy', 0xA20C: 'SpatialFrequencyResponse',
  0xA20F: 'FocalPlaneXResolution', 0xA210: 'FocalPlaneYResolution', 0xA214: 'SubjectLocation',
  0xA217: 'ExposureIndex', 0xA21B: 'SensingMethod', 0xA300: 'FileSource', 0xA301: 'SceneType',
  0xA302: 'CFAPattern', 0xA401: 'CustomRendered', 0xA402: 'ExposureMode', 0xA403: 'WhiteBalance',
  0xA404: 'DigitalZoomRatio', 0xA405: 'FocalLengthIn35mm', 0xA406: 'SceneCaptureType', 0xA407: 'GainControl',
  0xA408: 'Contrast', 0xA409: 'Saturation', 0xA40A: 'Sharpness', 0xA40B: 'DeviceSettingDescription',
  0xA40C: 'SubjectDistance', 0xA40D: 'SubjectArea', 0xA40E: 'MakerNote', 0xA420: 'ImageUniqueID',
};

const GPS_TAGS = {
  0x0000: 'GPSVersionID', 0x0001: 'GPSLatitudeRef', 0x0002: 'GPSLatitude', 0x0003: 'GPSLongitudeRef',
  0x0004: 'GPSLongitude', 0x0005: 'GPSAltitudeRef', 0x0006: 'GPSAltitude', 0x0007: 'GPSTimeStamp',
  0x0008: 'GPSSatellites', 0x0009: 'GPSStatus', 0x000A: 'GPSMeasureMode', 0x000B: 'GPSDOP',
  0x000C: 'GPSSpeedRef', 0x000D: 'GPSSpeed', 0x000E: 'GPSTrackRef', 0x000F: 'GPSTrack',
  0x0010: 'GPSImgDirectionRef', 0x0011: 'GPSImgDirection', 0x0012: 'GPSMapDatum',
  0x0013: 'GPSDestLatitudeRef', 0x0014: 'GPSDestLatitude', 0x0015: 'GPSDestLongitudeRef',
  0x0016: 'GPSDestLongitude', 0x0017: 'GPSDestBearingRef', 0x0018: 'GPSDestBearing',
  0x0019: 'GPSDestDistanceRef', 0x001A: 'GPSDestDistance', 0x001B: 'GPSProcessingMethod',
  0x001C: 'GPSAreaInformation', 0x001D: 'GPSDateStamp', 0x001E: 'GPSDifferential',
};


const ascii = (bytes, start, end) => Array.from(bytes.subarray(start, end), b => String.fromCharCode(b)).join('');
const u16be = (b, i) => (b[i] * 256 + b[i + 1]);
const u32be = (b, i) => new DataView(b.buffer, b.byteOffset, b.byteLength).getUint32(i, false);
const u32le = (b, i) => new DataView(b.buffer, b.byteOffset, b.byteLength).getUint32(i, true);
const u24le = (b, i) => b[i] + b[i + 1] * 256 + b[i + 2] * 65536;

function parseTiff(bytes) {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const size = dv.byteLength;
  const bounded = (pos, len) => Number.isSafeInteger(pos) && Number.isSafeInteger(len) && pos >= 0 && len >= 0 && pos <= size && len <= size - pos;
  if (!bounded(0, 8)) throw new Error('Truncated EXIF header');
  const order = ascii(bytes, 0, 2);
  if (order !== 'II' && order !== 'MM') throw new Error('Invalid EXIF byte order');
  const le = order === 'II';
  if (dv.getUint16(2, le) !== 42) throw new Error('Invalid EXIF TIFF header');
  const first = dv.getUint32(4, le);
  const widths = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 7: 1, 9: 4, 10: 8 };
  const visited = new Set();
  let truncated = false;
  function ifd(offset, dictionary) {
    const out = Object.create(null);
    if (!offset) return out;
    if (visited.has(offset)) throw new Error('Cyclic EXIF IFD');
    visited.add(offset);
    if (!bounded(offset, 2)) throw new Error('Invalid EXIF IFD offset');
    const count = dv.getUint16(offset, le);
    if (count > 512 || !bounded(offset + 2, count * 12 + 4)) throw new Error('Invalid EXIF entries');
    for (let n = 0; n < count; n++) {
      const e = offset + 2 + n * 12;
      const tag = dv.getUint16(e, le), type = dv.getUint16(e + 2, le), countValue = dv.getUint32(e + 4, le);
      const width = widths[type];
      if (!width || countValue > 65536) { truncated = true; continue; }
      const length = countValue * width;
      const at = length <= 4 ? e + 8 : dv.getUint32(e + 8, le);
      if (!bounded(at, length)) throw new Error('Invalid EXIF value offset');
      if (type === 7 || countValue === 0) continue; // raw vendor data is not displayed as text
      let value;
      if (type === 2) {
        if (length > MAX_TEXT_LENGTH) truncated = true;
        value = ascii(bytes, at, at + Math.min(length, MAX_TEXT_LENGTH)).replace(/\0.*$/, '');
      }
      else {
        const vals = [];
        if (countValue > 64) truncated = true;
        for (let i = 0; i < Math.min(countValue, 64); i++) {
          const p = at + i * width;
          if (type === 1) vals.push(dv.getUint8(p));
          if (type === 3) vals.push(dv.getUint16(p, le));
          if (type === 4) vals.push(dv.getUint32(p, le));
          if (type === 9) vals.push(dv.getInt32(p, le));
          if (type === 5 || type === 10) {
            const numerator = type === 5 ? dv.getUint32(p, le) : dv.getInt32(p, le);
            const denominator = type === 5 ? dv.getUint32(p + 4, le) : dv.getInt32(p + 4, le);
            vals.push(denominator === 0 ? null : numerator / denominator);
          }
        }
        value = countValue === 1 ? vals[0] : vals;
      }
      const key = dictionary[tag] || `Tag_0x${tag.toString(16)}`;
      out[key] = value;
    }
    return out;
  }
  const root = ifd(first, EXIF_TAGS);
  const exifPointer = root.ExifOffset;
  const gpsPointer = root.GPSOffset;
  if (Number.isInteger(exifPointer) && exifPointer > 0) Object.assign(root, ifd(exifPointer, EXIF_TAGS));
  const gps = Number.isInteger(gpsPointer) && gpsPointer > 0 ? ifd(gpsPointer, GPS_TAGS) : {};
  delete root.ExifOffset;
  delete root.GPSOffset;
  return { exif: root, gps, truncated };
}

function applyExif(meta, payload) {
  try {
    const start = ascii(payload, 0, 6) === 'Exif\0\0' ? 6 : 0;
    const parsed = parseTiff(payload.subarray(start));
    Object.assign(meta.exif, parsed.exif);
    Object.assign(meta.gps, parsed.gps);
    if (parsed.truncated) warn(meta, 'Some EXIF values were truncated or omitted');
  } catch (error) {
    warn(meta, `EXIF: ${error.message}`);
  }
}

/** Parse supported metadata without decoding image pixels. Throws on unsupported/truncated containers. */
export function parseMetadata(buf, fileName = '', mime = '') {
  const bytes = new Uint8Array(buf);
  const meta = { fileName, fileSize: bytes.length, mime, width: null, height: null,
    format: 'UNKNOWN', exif: {}, gps: {}, other: Object.create(null), warnings: [] };
  let segments = 0, exifBlocks = 0, textFields = 0;
  const checkSegment = () => {
    if (++segments <= MAX_SEGMENTS) return true;
    warn(meta, 'Metadata scan stopped at the segment limit; metadata may be incomplete');
    return false;
  };
  const readExif = payload => {
    if (++exifBlocks <= MAX_EXIF_BLOCKS) applyExif(meta, payload);
    else warn(meta, 'Additional EXIF blocks were not scanned');
  };
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xd8) {
    meta.format = 'JPEG';
    let off = 2;
    while (off < bytes.length) {
      if (!checkSegment()) break;
      if (bytes[off] !== 0xff) { warn(meta, 'Invalid JPEG marker'); break; }
      while (bytes[off] === 0xff) off++;
      if (off >= bytes.length) { warn(meta, 'Truncated JPEG marker'); break; }
      const marker = bytes[off++];
      if (marker === 0xd9 || marker === 0xda) break;
      if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
      if (off + 2 > bytes.length) { warn(meta, 'Truncated JPEG segment'); break; }
      const len = u16be(bytes, off);
      if (len < 2 || off + len > bytes.length) { warn(meta, 'Invalid JPEG segment length'); break; }
      const start = off + 2, end = off + len;
      if (marker === 0xe1 && ascii(bytes, start, Math.min(start + 6, end)) === 'Exif\0\0') readExif(bytes.subarray(start, end));
      if ([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf].includes(marker) && len >= 7) {
        meta.height = u16be(bytes, start + 1); meta.width = u16be(bytes, start + 3);
      }
      off = end;
    }
  } else if (bytes.length >= 8 && ascii(bytes, 0, 8) === '\x89PNG\r\n\x1a\n') {
    meta.format = 'PNG';
    let off = 8;
    while (off + 12 <= bytes.length) {
      if (!checkSegment()) break;
      const len = u32be(bytes, off), type = ascii(bytes, off + 4, off + 8), start = off + 8;
      if (len > bytes.length - off - 12) { warn(meta, 'Invalid PNG chunk length'); break; }
      const end = start + len;
      if (type === 'IHDR' && len >= 13) { meta.width = u32be(bytes, start); meta.height = u32be(bytes, start + 4); }
      if (type === 'eXIf') readExif(bytes.subarray(start, end));
      if (type === 'tEXt') {
        if (++textFields > MAX_TEXT_FIELDS) warn(meta, 'Additional PNG text fields were not scanned');
        else {
          let endKey = start;
          while (endKey < end && endKey - start <= 79 && bytes[endKey] !== 0) endKey++;
          if (endKey > start && endKey < end && endKey - start <= 79) {
            const valueEnd = Math.min(end, endKey + 1 + MAX_TEXT_LENGTH);
            meta.other[ascii(bytes, start, endKey)] = ascii(bytes, endKey + 1, valueEnd);
            if (valueEnd < end) warn(meta, 'Some PNG text values were truncated');
          } else warn(meta, 'Invalid or unsupported PNG text field');
        }
      }
      if (type === 'zTXt' || type === 'iTXt') warn(meta, 'Compressed or international PNG text may not be displayed');
      off = end + 4;
      if (type === 'IEND') break;
    }
  } else if (bytes.length >= 12 && ascii(bytes, 0, 4) === 'RIFF' && ascii(bytes, 8, 12) === 'WEBP') {
    meta.format = 'WEBP';
    const declared = u32le(bytes, 4) + 8;
    const endFile = Math.min(bytes.length, declared);
    if (declared > bytes.length) warn(meta, 'Truncated WebP container');
    let off = 12;
    while (off + 8 <= endFile) {
      if (!checkSegment()) break;
      const type = ascii(bytes, off, off + 4), len = u32le(bytes, off + 4), start = off + 8;
      if (len > endFile - start) { warn(meta, 'Invalid WebP chunk length'); break; }
      const end = start + len;
      if (type === 'VP8X' && len >= 10) { meta.width = 1 + u24le(bytes, start + 4); meta.height = 1 + u24le(bytes, start + 7); }
      if (type === 'VP8 ' && len >= 10 && bytes[start + 3] === 0x9d && bytes[start + 4] === 0x01 && bytes[start + 5] === 0x2a) {
        meta.width = (bytes[start + 6] | bytes[start + 7] << 8) & 0x3fff;
        meta.height = (bytes[start + 8] | bytes[start + 9] << 8) & 0x3fff;
      }
      if (type === 'VP8L' && len >= 5 && bytes[start] === 0x2f) {
        const bits = u32le(bytes, start + 1);
        meta.width = (bits & 0x3fff) + 1; meta.height = ((bits >>> 14) & 0x3fff) + 1;
      }
      if (type === 'EXIF') readExif(bytes.subarray(start, end));
      off = end + (len & 1);
    }
  } else {
    throw new Error('Unsupported or invalid image format');
  }
  if (!meta.width || !meta.height) warn(meta, 'Image dimensions unavailable; file may be incomplete');
  return meta;
}
