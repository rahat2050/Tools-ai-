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

const SUBTLE = globalThis.crypto?.subtle;
const ENC_ALG = { name: 'AES-GCM' };
const DERIVE_ALG = { name: 'PBKDF2', hash: 'SHA-256', iterations: 100000 };

async function deriveKeyFromPassword(password, salt) {
  const base = await SUBTLE.importKey('raw', new TextEncoder().encode(password), { name: 'PBKDF2' }, false, ['deriveKey', 'deriveBits']);
  return SUBTLE.deriveKey(DERIVE_ALG, base, { name: 'AES-GCM', length: 256 }, false, ['wrapKey', 'unwrapKey', 'encrypt', 'decrypt']);
}

async function hashPassword(password, salt) {
  const key = await deriveKeyFromPassword(password, salt);
  return SUBTLE.exportKey('raw', key);
}

async function wrapKey(key, wrapKey) {
  const wrapped = await SUBTLE.wrapKey('jwk', key, wrapKey, ENC_ALG);
  return btoa(String.fromCharCode(...new Uint8Array(wrapped)));
}

async function unwrapKey(wrappedB64, wrapKey) {
  const wrapped = new Uint8Array(atob(wrappedB64).split('').map(c => c.charCodeAt(0)));
  return SUBTLE.unwrapKey('jwk', wrapped, wrapKey, ENC_ALG, { name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']);
}

/* ------------------------------------------------------- account management */
export function getAccount() {
  return account ? { username: account.username, createdAt: account.createdAt } : null;
}
export function isAuthenticated() {
  return account !== null && settingsKey !== null;
}

/** Create a new account. Returns { username, createdAt } or throws. */
export async function createAccount(username, password) {
  if (!username || typeof username !== 'string' || username.length < 3 || username.length > 40) {
    throw new Error('Username must be 3-40 characters');
  }
  if (!password || typeof password !== 'string' || password.length < 8) {
    throw new Error('Password must be at least 8 characters');
  }
  const existing = readAccount();
  if (existing) throw new Error('An account already exists. Sign out first.');

  const salt = globalThis.crypto.getRandomValues(new Uint8Array(16));
  const passwordKey = await deriveKeyFromPassword(password, salt);
  const passwordHash = await SUBTLE.exportKey('raw', passwordKey);

  const newSettingsKey = await SUBTLE.generateKey(ENC_ALG, true, ['encrypt', 'decrypt']);
  const settingsKeyJwk = await SUBTLE.exportKey('jwk', newSettingsKey);
  const wrapped = await wrapKey(settingsKeyJwk, passwordKey);

  const newAccount = {
    username,
    createdAt: Date.now(),
    salt: btoa(String.fromCharCode(...salt)),
    passwordHash: btoa(String.fromCharCode(...passwordHash)),
    wrappedSettingsKey: wrapped,
  };

  settingsKey = newSettingsKey;
  account = newAccount;
  writeAccount();

  return { username: account.username, createdAt: account.createdAt };
}

/** Sign in to an existing account. Returns { username, createdAt } or throws. */
export async function signIn(username, password) {
  const stored = readAccount();
  if (!stored) throw new Error('No account found. Create one first.');
  if (stored.username !== username) throw new Error('Unknown username.');

  const salt = new Uint8Array(atob(stored.salt).split('').map(c => c.charCodeAt(0)));
  const passwordHash = new Uint8Array(atob(stored.passwordHash).split('').map(c => c.charCodeAt(0)));
  const passwordKey = await deriveKeyFromPassword(password, salt);
  const computed = await SUBTLE.exportKey('raw', passwordKey);

  if (computed.length !== passwordHash.length || !computed.every((b, i) => b === passwordHash[i])) {
    throw new Error('Incorrect password.');
  }

  settingsKey = await unwrapKey(stored.wrappedSettingsKey, passwordKey);

  account = { username: stored.username, createdAt: stored.createdAt };
  writeAccount();
  document.dispatchEvent(new CustomEvent('toolsai:settings'));
  return { username: account.username, createdAt: account.createdAt };
}

/** Sign out. Clears account state and settings key. */
export function signOut() {
  account = null;
  settingsKey = null;
  localStorage.removeItem(ACCT_KEY);
  document.dispatchEvent(new CustomEvent('toolsai:signout'));
}

/** Change password. Re-wraps settingsKey with new password-derived key. */
export async function changePassword(oldPassword, newPassword) {
  if (!account || !settingsKey) throw new Error('Not signed in.');
  const stored = readAccount();
  if (!stored) throw new Error('No account found.');

  const salt = new Uint8Array(atob(stored.salt).split('').map(c => c.charCodeAt(0)));
  const passwordKey = await deriveKeyFromPassword(oldPassword, salt);
  const computed = await SUBTLE.exportKey('raw', passwordKey);
  const passwordHash = new Uint8Array(atob(stored.passwordHash).split('').map(c => c.charCodeAt(0)));
  if (computed.length !== passwordHash.length || !computed.every((b, i) => b === passwordHash[i])) {
    throw new Error('Incorrect current password.');
  }

  if (!newPassword || newPassword.length < 8) {
    throw new Error('New password must be at least 8 characters.');
  }

  const newSalt = globalThis.crypto.getRandomValues(new Uint8Array(16));
  const newPasswordKey = await deriveKeyFromPassword(newPassword, newSalt);
  const newPasswordHash = await SUBTLE.exportKey('raw', newPasswordKey);
  const newWrapped = await wrapKey(await SUBTLE.exportKey('jwk', settingsKey), newPasswordKey);

  const newAccount = {
    ...stored,
    salt: btoa(String.fromCharCode(...newSalt)),
    passwordHash: btoa(String.fromCharCode(...newPasswordHash)),
    wrappedSettingsKey: newWrapped,
  };
  account = newAccount;
  writeAccount();
  return { username: account.username };
}

/** Export settings as an encrypted blob for cross-device sync. */
export async function exportEncryptedBackup(backupPassword) {
  if (!account || !settingsKey) throw new Error('Not signed in.');
  if (!backupPassword || backupPassword.length < 8) {
    throw new Error('Backup password must be at least 8 characters.');
  }

  const salt = globalThis.crypto.getRandomValues(new Uint8Array(16));
  const backupKey = await deriveKeyFromPassword(backupPassword, salt);
  const payload = { global: globalSettings, tools: toolSettings, exportedAt: Date.now() };
  const pt = new TextEncoder().encode(JSON.stringify(payload));
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
  const ct = await SUBTLE.encrypt({ ...ENC_ALG, iv }, backupKey, pt);
  const combined = new Uint8Array(iv.length + ct.byteLength);
  combined.set(iv);
  combined.set(new Uint8Array(ct), iv.length);

  return {
    version: 1,
    username: account.username,
    exportedAt: Date.now(),
    salt: btoa(String.fromCharCode(...salt)),
    data: btoa(String.fromCharCode(...combined)),
  };
}

/** Import settings from an encrypted backup blob. */
export async function importEncryptedBackup(backupBlob, backupPassword) {
  if (!account || !settingsKey) throw new Error('Not signed in.');
  if (!backupPassword || backupPassword.length < 8) {
    throw new Error('Backup password must be at least 8 characters.');
  }

  const salt = new Uint8Array(atob(backupBlob.salt).split('').map(c => c.charCodeAt(0)));
  const backupKey = await deriveKeyFromPassword(backupPassword, salt);
  const combined = new Uint8Array(atob(backupBlob.data).split('').map(c => c.charCodeAt(0)));
  const iv = combined.slice(0, 12);
  const ct = combined.slice(12);
  const pt = await SUBTLE.decrypt({ ...ENC_ALG, iv }, backupKey, ct);
  const decrypted = JSON.parse(new TextDecoder().decode(pt));

  globalSettings = { ...DEFAULT_GLOBAL, ...(decrypted.global || {}) };
  toolSettings = decrypted.tools || {};
  writeLS();
  document.dispatchEvent(new CustomEvent('toolsai:settings'));
  return { importedAt: decrypted.exportedAt };
}

/* ------------------------------------------------------- account helpers */
function readAccount() {
  try {
    return JSON.parse(localStorage.getItem(ACCT_KEY) || 'null');
  } catch {
    return null;
  }
}
function writeAccount() {
  if (account) {
    localStorage.setItem(ACCT_KEY, JSON.stringify(account));
  } else {
    localStorage.removeItem(ACCT_KEY);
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