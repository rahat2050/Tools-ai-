/* Shared browser image decoding helpers. */

/**
 * Decode an image with its EXIF orientation applied when the browser supports
 * the ImageBitmap option. Older engines fall back to their normal decoder.
 */
export async function decodeImage(file) {
  try {
    return await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch (firstError) {
    try {
      return await createImageBitmap(file);
    } catch {
      throw firstError;
    }
  }
}

/** Prepare a browser-decoded image for APIs that accept PNG only. */
export async function imageToPng(file, maxDimension) {
  const bitmap = await decodeImage(file);
  try {
    const scale = Math.min(1, maxDimension / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Canvas is unavailable');
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    return await new Promise((resolve, reject) => canvas.toBlob(
      blob => blob ? resolve(blob) : reject(new Error('Could not encode PNG')),
      'image/png',
    ));
  } finally {
    bitmap.close?.();
  }
}
