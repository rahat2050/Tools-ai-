/* Tools AI — settings store (localStorage) + tool registry cache */
import { detectLang } from './i18n.js';

const LS_KEY = 'toolsai.settings.v1';
const REG_KEY = 'toolsai.registry.v1';

const DEFAULT_GLOBAL = {
  lang: detectLang(),
  theme: 'light',
  cacheModel: true,
  telemetryEnabled: false,
};

let globalSettings = { ...DEFAULT_GLOBAL };
let toolSettings = {}; // { [toolId]: { [key]: value } }
let registry = null;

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
  if (data.app !== 'tools-ai' || typeof data !== 'object' || data === null) throw new Error('bad file');
  globalSettings = { ...DEFAULT_GLOBAL, ...(data.global || {}) };
  toolSettings = data.tools && typeof data.tools === 'object' ? data.tools : {};
  writeLS();
  return { global: globalSettings, tools: toolSettings };
}

/* ------------------------------------------------------- model cache (Cache API) */
export const MODEL_CACHE_NAME = 'toolsai-model-v1';
export const MODEL_URL = '/v1/isnet-small.onnx';

export async function fetchModelBytes(onProgress, useCache = true) {
  if (!('caches' in globalThis) || !useCache) {
    const res = await fetch(MODEL_URL);
    if (!res.ok) throw new Error('model fetch HTTP ' + res.status);
    return res.arrayBuffer();
  }
  const cache = await caches.open(MODEL_CACHE_NAME);
  let resp = await cache.match(MODEL_URL);
  if (!resp) {
    const res = await fetch(MODEL_URL);
    if (!res.ok) throw new Error('model fetch HTTP ' + res.status);
    const total = Number(res.headers.get('Content-Length') || 0);
    const reader = res.body.getReader();
    const chunks = [];
    let got = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      got += value.length;
      if (onProgress && total) onProgress(Math.min(99, Math.round((got / total) * 100)));
    }
    const buf = new Uint8Array(got);
    let off = 0;
    for (const c of chunks) {
      buf.set(c, off);
      off += c.length;
    }
    resp = new Response(buf, { headers: { 'Content-Type': 'application/octet-stream', 'Content-Length': String(got) } });
    await cache.put(MODEL_URL, resp.clone());
    if (onProgress) onProgress(100);
    return buf.buffer;
  }
  return resp.arrayBuffer();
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