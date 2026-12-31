/* Pure PDF page-selection helpers shared by the converter UI and conversion path. */

/** Return all page numbers for a PDF, or an empty array for an invalid count. */
export function allPageNumbers(pageCount) {
  if (!Number.isInteger(pageCount) || pageCount < 1) return [];
  return Array.from({ length: pageCount }, (_, index) => index + 1);
}

/**
 * Calculate a PDF raster scale without exceeding the requested resolution or
 * the per-page pixel budget. Large pages may still be downscaled to fit the cap.
 */
export function pdfRenderScale(baseWidth, baseHeight, requestedScale = 1, maxPagePixels = 12_000_000) {
  const basePixels = Math.max(1, baseWidth * baseHeight);
  const requested = Number(requestedScale);
  const scale = Number.isFinite(requested) && requested > 0 ? Math.min(2, requested) : 1;
  return Math.min(scale, Math.sqrt(maxPagePixels / basePixels));
}

/** Validate and de-duplicate a list of 1-based page numbers. */
export function normalizePageNumbers(pages, pageCount) {
  if (!Number.isInteger(pageCount) || pageCount < 1 || !Array.isArray(pages)) return null;
  const unique = [...new Set(pages)];
  if (unique.some(page => !Number.isInteger(page) || page < 1 || page > pageCount)) return null;
  return unique.sort((a, b) => a - b);
}

/**
 * Parse a user-facing range such as "1-3, 5, 8-9".
 * Returns a sorted array, or null for an empty/invalid/out-of-range expression.
 */
export function parsePageRange(value, pageCount) {
  if (!Number.isInteger(pageCount) || pageCount < 1 || typeof value !== 'string' || !value.trim()) return null;
  const pages = new Set();
  for (const part of value.split(',')) {
    const match = part.trim().match(/^(\d+)(?:\s*-\s*(\d+))?$/);
    if (!match) return null;
    const start = Number(match[1]);
    const end = match[2] === undefined ? start : Number(match[2]);
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end)
      || start < 1 || end < start || end > pageCount) return null;
    for (let page = start; page <= end; page++) pages.add(page);
  }
  return pages.size ? [...pages].sort((a, b) => a - b) : null;
}

/** Format selected pages compactly, e.g. [1, 2, 3, 5] -> "1-3, 5". */
export function formatPageRange(pages) {
  if (!Array.isArray(pages) || !pages.length) return '';
  const sorted = [...new Set(pages)].sort((a, b) => a - b);
  const parts = [];
  let start = sorted[0];
  let previous = start;
  for (let index = 1; index <= sorted.length; index++) {
    const page = sorted[index];
    if (page === previous + 1) { previous = page; continue; }
    parts.push(start === previous ? String(start) : `${start}-${previous}`);
    start = previous = page;
  }
  return parts.join(', ');
}
