/* Tools AI — private recent-work history
 * Only small metadata and an optional thumbnail are kept in localStorage. Original
 * files and full output blobs never leave the page or get uploaded by this module.
 */

const HISTORY_KEY = 'toolsai.history.v1';
const MAX_ITEMS = 8;

function read() {
  try {
    const value = JSON.parse(localStorage.getItem(HISTORY_KEY) || '[]');
    return Array.isArray(value) ? value.filter((item) => item && typeof item === 'object') : [];
  } catch {
    return [];
  }
}

function notify() {
  try {
    const EventCtor = document.defaultView?.CustomEvent || globalThis.CustomEvent;
    if (EventCtor) document.dispatchEvent(new EventCtor('toolsai:history'));
  } catch {
    // History is an enhancement; storage/event failures must not break a tool.
  }
}

function write(items) {
  try {
    localStorage.setItem(HISTORY_KEY, JSON.stringify(items.slice(0, MAX_ITEMS)));
    notify();
  } catch {
    // Quota/private-mode errors are deliberately ignored. The tool result still works.
  }
}

export function getHistory() {
  return read();
}

export function clearHistory() {
  try { localStorage.removeItem(HISTORY_KEY); } catch {}
  notify();
}

export function removeHistory(id) {
  write(read().filter((item) => item.id !== id));
}

function outputSource(target, kind) {
  if (!target) return '';
  if (kind === 'batch') {
    return target.querySelector('.bitem .bstatus.done')?.closest('.bitem')?.querySelector('img')?.getAttribute('src') ||
      target.querySelector('.batch-item.done img')?.getAttribute('src') || '';
  }
  return target.querySelector('img')?.getAttribute('src') || '';
}

async function makeThumbnail(target, kind) {
  const src = outputSource(target, kind);
  if (!src || typeof fetch !== 'function' || typeof createImageBitmap !== 'function') return null;
  try {
    const response = await fetch(src);
    if (!response.ok) return null;
    const bitmap = await createImageBitmap(await response.blob());
    try {
      const max = 180;
      const scale = Math.min(1, max / Math.max(bitmap.width, bitmap.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      return canvas.toDataURL('image/jpeg', 0.76);
    } finally {
      bitmap.close?.();
    }
  } catch {
    return null;
  }
}

/**
 * Add one completed operation to the private recent-work list.
 * `target` is used only while the page is open to create a small local thumbnail.
 */
export async function recordResult({ signature, toolName, page, kind = 'image', count = 1, target }) {
  const safePage = typeof page === 'string' && page.startsWith('/tools/') ? page : '/';
  const items = read();
  const existing = items.find((item) => item.signature === signature && item.page === safePage);
  if (existing) return existing;

  const entry = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    signature: String(signature || '').slice(0, 500),
    toolName: String(toolName || 'Tools AI').slice(0, 120),
    page: safePage,
    kind: ['image', 'batch', 'metadata'].includes(kind) ? kind : 'image',
    count: Math.max(1, Number(count) || 1),
    createdAt: new Date().toISOString(),
    thumbnail: null,
  };

  // Write metadata first so a storage quota error cannot block the operation.
  write([entry, ...items]);
  const thumbnail = await makeThumbnail(target, entry.kind);
  if (thumbnail) {
    const latest = read().map((item) => item.id === entry.id ? { ...item, thumbnail } : item);
    write(latest);
    entry.thumbnail = thumbnail;
  }
  return entry;
}

export const HISTORY_LIMIT = MAX_ITEMS;
