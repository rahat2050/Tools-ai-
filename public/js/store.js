/* Tools AI — settings store (localStorage) + tool registry cache */
import { detectLang } from './i18n.js';

const LS_KEY = 'toolsai.settings.v1';
const REG_KEY = 'toolsai.registry.v1';
const ACCT_KEY = 'toolsai.account.v1';

const DEFAULT_GLOBAL = {
  lang: detectLang(),
  theme: 'light',
  cacheModel: true,
  telemetryEnabled: false,
};

let globalSettings = { ...DEFAULT_GLOBAL };
let toolSettings = {}; // { [toolId]: { [key]: value } }
let registry = null;

/* Account state */
let account = null; // { username, createdAt } when signed in
let settingsKey = null; // CryptoKey for encrypting settings backup (only in memory)

/* The former account/backup implementation was unsafe and non-functional.
   Keep the public API fail-closed until a reviewed replacement and migration exist.
   Never delete legacy account data as a side effect of signing out. */
export function getAccount() {
  return account ? { username: account.username, createdAt: account.createdAt } : null;
}
export function isAuthenticated() { return false; }
const accountUnavailable = () => { throw new Error('Local accounts and encrypted backups are temporarily unavailable.'); };
export async function createAccount() { return accountUnavailable(); }
export async function signIn() { return accountUnavailable(); }
export async function changePassword() { return accountUnavailable(); }
export async function exportEncryptedBackup() { return accountUnavailable(); }
export async function importEncryptedBackup() { return accountUnavailable(); }
export function signOut() {
  account = null;
  settingsKey = null;
  document.dispatchEvent(new CustomEvent('toolsai:signout'));
}

/* ------------------------------------------------------- account helpers */
function readAccount() {
  try {
    return JSON.parse(localStorage.getItem(ACCT_KEY) || 'null');
  } catch {
    return null;
  }
}
function readLS() {
  try {
    return JSON.parse(localStorage.getItem(LS_KEY) || 'null');
  } catch {
    return null;
  }
}
function writeLS() {
  localStorage.setItem(LS_KEY, JSON.stringify({ global: globalSettings, tools: toolSettings }));
  document.dispatchEvent(new CustomEvent('toolsai:settings'));
}

export function loadAll() {
  const raw = readLS();
  if (raw) {
    globalSettings = { ...DEFAULT_GLOBAL, ...(raw.global || {}) };
    toolSettings = raw.tools || {};
  }
  // Restore account info from localStorage (settingsKey stays null until sign-in)
  const stored = readAccount();
  if (stored) {
    account = { username: stored.username, createdAt: stored.createdAt };
  }
  return { global: globalSettings, tools: toolSettings };
}

export function getGlobal(key) {
  return globalSettings[key];
}
export function setGlobal(key, value) {
  globalSettings[key] = value;
  writeLS();
}
export function getToolSettings(toolId) {
  return { ...(toolSettings[toolId] || {}) };
}
export function setToolSetting(toolId, key, value) {
  toolSettings[toolId] = { ...(toolSettings[toolId] || {}), [key]: value };
  writeLS();
}
export function setToolSettings(toolId, values) {
  toolSettings[toolId] = { ...(toolSettings[toolId] || {}), ...values };
  writeLS();
}
export function resetTool(toolId) {
  delete toolSettings[toolId];
  writeLS();
}
export function isToolEnabled(toolId) {
  const st = toolSettings[toolId];
  return !st || st.__enabled !== false;
}
export function setToolEnabled(toolId, on) {
  toolSettings[toolId] = { ...(toolSettings[toolId] || {}), __enabled: on };
  writeLS();
}
export function resetEverything() {
  globalSettings = { ...DEFAULT_GLOBAL, lang: globalSettings.lang, theme: globalSettings.theme };
  toolSettings = {};
  writeLS();
}

/* ------------------------------------------------------- registry */
export async function getRegistry(force = false) {
  if (registry && !force) return registry;
  try {
    const res = await fetch('/api/tools', { cache: 'no-cache' });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    registry = await res.json();
    localStorage.setItem(REG_KEY, JSON.stringify(registry));
    return registry;
  } catch (e) {
    try {
      const cached = JSON.parse(localStorage.getItem(REG_KEY) || 'null');
      if (cached) return (registry = cached);
    } catch {}
    throw e;
  }
}

/** Effective settings for a tool = schema defaults + stored overrides */
export function effectiveSettings(tool, stored = getToolSettings(tool.id)) {
  const out = {};
  for (const s of tool.settings || []) out[s.key] = s.default;
  for (const [k, v] of Object.entries(stored)) if (!k.startsWith('__')) out[k] = v;
  return out;
}

/* ------------------------------------------------------- export / import */
export function exportBlob() {
  return new Blob([JSON.stringify({ app: 'tools-ai', version: 1, exportedAt: new Date().toISOString(), global: globalSettings, tools: toolSettings }, null, 2)], {
    type: 'application/json',
  });
}
export async function importJSON(text) {
  const data = JSON.parse(text);
  if (typeof data !== 'object' || data === null || data.app !== 'tools-ai') throw new Error('bad file');
  globalSettings = { ...DEFAULT_GLOBAL, ...(data.global || {}) };
  toolSettings = data.tools && typeof data.tools === 'object' ? data.tools : {};
  writeLS();
  return { global: globalSettings, tools: toolSettings };
}

/* ------------------------------------------------------- model cache (Cache API) */
export const MODEL_CACHE_NAME = 'toolsai-model-v1';
export const MODEL_URL = '/v1/isnet-small.onnx';

// Pinned to v1/manifest.json; the server verifies assembly too. This also protects
// against stale/corrupt browser Cache API entries before they reach the runtime.
export const MODEL_SIZE = 44342436;
export const MODEL_SHA256 = '7001d60734fdc112dd9c062635fb59cd401fb82a9d4213134bce4dbd655c803a';
async function verifiedModel(buffer) {
  if (buffer.byteLength !== MODEL_SIZE) throw new Error('Model size mismatch');
  if (!globalThis.crypto?.subtle) throw new Error('Web Crypto is required to verify the model');
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', buffer));
  const hash = Array.from(digest, b => b.toString(16).padStart(2, '0')).join('');
  if (hash !== MODEL_SHA256) throw new Error('Model checksum mismatch');
  return buffer;
}

export async function fetchModelBytes(onProgress, useCache = true) {
  const cache = ('caches' in globalThis && useCache) ? await caches.open(MODEL_CACHE_NAME) : null;
  if (cache) {
    const cached = await cache.match(MODEL_URL);
    if (cached) {
      try {
        const bytes = await verifiedModel(await cached.arrayBuffer());
        if (onProgress) onProgress(100);
        return bytes;
      } catch {
        await cache.delete(MODEL_URL); // reject corrupt or outdated entries; try the network once
      }
    }
  }
  const res = await fetch(MODEL_URL);
  if (!res.ok) throw new Error('model fetch HTTP ' + res.status);
  const declared = Number(res.headers.get('Content-Length') || 0);
  if (declared > MODEL_SIZE) throw new Error('Model size mismatch');
  const chunks = [];
  let got = 0;
  if (res.body?.getReader) {
    const reader = res.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      got += value.length;
      if (got > MODEL_SIZE) { await reader.cancel(); throw new Error('Model size mismatch'); }
      chunks.push(value);
      if (onProgress) onProgress(Math.min(99, Math.round((got / MODEL_SIZE) * 100)));
    }
  } else {
    const bytes = new Uint8Array(await res.arrayBuffer());
    got = bytes.length;
    chunks.push(bytes);
  }
  if (got !== MODEL_SIZE) throw new Error('Model size mismatch');
  const buf = new Uint8Array(got);
  let off = 0;
  for (const chunk of chunks) { buf.set(chunk, off); off += chunk.length; }
  await verifiedModel(buf.buffer);
  if (cache) {
    try { await cache.put(MODEL_URL, new Response(buf, { headers: { 'Content-Type': 'application/octet-stream', 'Content-Length': String(got) } })); }
    catch (error) { console.warn('Model cache unavailable:', error.message); }
  }
  if (onProgress) onProgress(100);
  return buf.buffer;
}

/* ------------------------------------------------------- service worker */
export function registerSW() {
  if (!('serviceWorker' in navigator)) return;
  if (location.protocol !== 'https:' && location.hostname !== 'localhost' && location.hostname !== '127.0.0.1') return;
  navigator.serviceWorker.register('/sw.js').catch((e) => console.warn('SW registration failed:', e.message));
}

export async function clearModelCache() {
  let cleared = false;
  if ('caches' in globalThis) {
    cleared = (await caches.delete(MODEL_CACHE_NAME)) || cleared;
  }
  try {
    if ('serviceWorker' in navigator) {
      /* nothing registered today; kept for future offline support */
    }
  } catch {}
  return cleared;
}

export async function modelCacheSize() {
  if (!('caches' in globalThis)) return -1;
  try {
    const cache = await caches.open(MODEL_CACHE_NAME);
    const keys = await cache.keys();
    if (!keys.length) return 0;
    const resp = await cache.match(MODEL_URL);
    if (!resp) return 0;
    const blob = await resp.blob();
    return blob.size;
  } catch {
    return -1;
  }
}

/* ------------------------------------------------------- opt-in performance telemetry */
/* Collected locally only. Never sent anywhere without explicit user consent
 * (the telemetryEnabled global setting). Stored in localStorage under LS_TELEMETRY. */
const LS_TELEMETRY = 'toolsai.telemetry.v1';

const TELEMETRY_KEYS = [
  'inferRequests',
  'inferMsTotal',
  'inferErrors',
  'upscaleRequests',
  'upscaleMsTotal',
  'upscaleErrors',
  'mattingRequests',
  'decontaminateRequests',
];

function readTelemetry() {
  try {
    return JSON.parse(localStorage.getItem(LS_TELEMETRY) || 'null');
  } catch {
    return null;
  }
}
function writeTelemetry(data) {
  localStorage.setItem(LS_TELEMETRY, JSON.stringify(data));
}

export function getTelemetryEnabled() {
  return globalSettings.telemetryEnabled === true;
}
export function setTelemetryEnabled(on) {
  globalSettings.telemetryEnabled = on === true;
  writeLS();
  if (!on) {
    writeTelemetry(null);
  }
}

/** Record a telemetry event. No-op if telemetry is disabled. */
export function recordTelemetry(event) {
  if (!getTelemetryEnabled()) return;
  const data = readTelemetry() || { startedAt: Date.now(), events: 0 };
  data.events = (data.events || 0) + 1;
  data.lastEvent = Date.now();
  data[event] = (data[event] || 0) + 1;
  writeTelemetry(data);
}

/** Record inference timing. */
export function recordInferMs(ms, tool) {
  if (!getTelemetryEnabled()) return;
  const data = readTelemetry() || { startedAt: Date.now(), events: 0 };
  data.events = (data.events || 0) + 1;
  data.lastEvent = Date.now();
  data.inferRequests = (data.inferRequests || 0) + 1;
  data.inferMsTotal = (data.inferMsTotal || 0) + ms;
  const key = `infer_${tool}`;
  data[key] = (data[key] || 0) + 1;
  writeTelemetry(data);
}

/** Get all telemetry data (or null if disabled/empty). */
export function getTelemetry() {
  if (!getTelemetryEnabled()) return null;
  return readTelemetry();
}

/** Reset telemetry data. */
export function resetTelemetry() {
  writeTelemetry(null);
}