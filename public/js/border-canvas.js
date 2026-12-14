/* Shared border renderer for single-image and batch exports. */
function roundedPath(ctx, x, y, width, height, radius) {
  const r = Math.min(Math.max(0, radius), width / 2, height / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + width - r, y);
  ctx.quadraticCurveTo(x + width, y, x + width, y + r);
  ctx.lineTo(x + width, y + height - r);
  ctx.quadraticCurveTo(x + width, y + height, x + width - r, y + height);
  ctx.lineTo(x + r, y + height);
  ctx.quadraticCurveTo(x, y + height, x, y + height - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

export function drawBorder(canvas, bitmap, settings) {
  const outer = Math.max(0, Number(settings.borderWidth) || 0);
  const inner = settings.inner === true || settings.inner === 'true'
    ? Math.max(0, Number(settings.innerWidth) || 0) : 0;
  const inset = outer + inner;
  canvas.width = bitmap.width + 2 * inset;
  canvas.height = bitmap.height + 2 * inset;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas is unavailable');
  const rounded = settings.rounded === true || settings.rounded === 'true';
  const radius = rounded ? Math.max(0, Number(settings.radius) || 0) : 0;

  // JPEG has no alpha channel. Use white for its otherwise transparent corners.
  if (settings.format === 'jpeg') {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }
  ctx.save();
  if (radius) {
    roundedPath(ctx, 0, 0, canvas.width, canvas.height, radius);
    ctx.clip();
  }
  ctx.fillStyle = settings.borderColor || '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  if (inner) {
    ctx.fillStyle = settings.innerColor || '#000000';
    ctx.fillRect(outer, outer, bitmap.width + 2 * inner, bitmap.height + 2 * inner);
  }
  ctx.drawImage(bitmap, inset, inset);
  ctx.restore();
  return canvas;
}

export function borderOutput(settings) {
  const format = settings.format === 'jpeg' ? 'jpeg' : settings.format === 'webp' ? 'webp' : 'png';
  return {
    mime: `image/${format}`,
    ext: format === 'jpeg' ? 'jpg' : format,
    quality: format === 'png' ? undefined : Math.max(0, Math.min(1, (Number(settings.quality) || 0) / 100)),
  };
}
