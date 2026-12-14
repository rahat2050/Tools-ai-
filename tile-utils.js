/** Plan overlapping tiles, including when one image dimension is smaller than a tile. */
export function tileStarts(length, tileSize, overlap) {
  const step = tileSize - overlap;
  const count = Math.max(1, Math.ceil((length - overlap) / step));
  return Array.from({ length: count }, (_, i) => Math.max(0, Math.min(i * step, length - tileSize)));
}

/** Fade only edges shared with another tile; never zero an outer image border. */
export function tileWeight(position, size, start, fullSize, overlap) {
  let weight = 1;
  if (start > 0) weight = Math.min(weight, position / overlap);
  if (start + size < fullSize) weight = Math.min(weight, (size - 1 - position) / overlap);
  return weight;
}
