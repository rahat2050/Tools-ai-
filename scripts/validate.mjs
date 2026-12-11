/**
 * Tools AI static validation (zero dependencies).
 * Checks config/schema consistency, file existence, and basic i18n sanity.
 *
 * Usage: node scripts/validate.mjs
 */
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const PUB = path.join(ROOT, 'public');
const errors = [];
const warns = [];

function ok(msg) { console.log(`ok  ${msg}`); }
function bad(msg) { errors.push(msg); console.error(`FAIL ${msg}`); }
function warn(msg) { warns.push(msg); console.warn(`warn ${msg}`); }

function readJSON(rel) {
  const p = path.join(ROOT, rel);
  return JSON.parse(readFileSync(p, 'utf8'));
}

// 1) config/tools.json
let config;
try {
  config = readJSON('config/tools.json');
  ok('config/tools.json parses as JSON');
} catch (e) {
  bad(`config/tools.json invalid JSON: ${e.message}`);
  process.exit(1);
}

if (typeof config.schemaVersion !== 'number') bad('config.schemaVersion missing/invalid');
if (!config.service?.name) bad('config.service.name missing');
if (!config.service?.version) bad('config.service.version missing');
if (!Array.isArray(config.tools) || config.tools.length === 0) bad('config.tools missing/empty');

// 2) version consistency
try {
  const pkg = readJSON('package.json');
  if (pkg.version !== config.service.version) {
    bad(`version mismatch: package.json=${pkg.version} config.service.version=${config.service.version}`);
  } else {
    ok(`version consistent (${pkg.version})`);
  }
} catch (e) {
  bad(`package.json read failed: ${e.message}`);
}

const allowedStatuses = new Set(['available', 'beta', 'planned']);
const ids = new Set();
for (const tool of config.tools) {
  const id = tool.id;
  if (!id || typeof id !== 'string') { bad('tool missing id'); continue; }
  if (ids.has(id)) bad(`duplicate tool id: ${id}`);
  ids.add(id);

  if (!allowedStatuses.has(tool.status)) bad(`${id}: invalid status "${tool.status}"`);
  if (!tool.name) bad(`${id}: missing name`);
  if (!tool.description) bad(`${id}: missing description`);
  if (!Array.isArray(tool.tags)) bad(`${id}: tags must be an array`);
  if (!Array.isArray(tool.settings)) bad(`${id}: settings must be an array`);

  // page checks
  if (tool.status === 'available' || tool.status === 'beta') {
    if (!tool.page) {
      bad(`${id}: available/beta tool missing "page" field`);
    } else {
      const pagePath = path.join(PUB, tool.page.replace(/^\//, ''));
      if (!existsSync(pagePath)) bad(`${id}: page file missing: ${tool.page}`);
      else {
        const pageHtml = readFileSync(pagePath, 'utf8');
        ok(`${id}: page exists (${tool.page})`);
        const scriptUrl = `/js/${id}.js`;
        if (!existsSync(path.join(PUB, scriptUrl.replace(/^\//, '')))) bad(`${id}: tool module missing: ${scriptUrl}`);
        if (!pageHtml.includes(`src="${scriptUrl}"`) && !pageHtml.includes(`src='${scriptUrl}'`)) {
          bad(`${id}: page does not load its tool module: ${scriptUrl}`);
        }
      }
    }
  } else if (tool.page) {
    const pagePath = path.join(PUB, tool.page.replace(/^\//, ''));
    if (!existsSync(pagePath)) bad(`${id}: planned tool page file missing: ${tool.page}`);
  }

  // settings sanity
  for (const s of tool.settings || []) {
    if (!s.key) bad(`${id}: setting missing key`);
    if (!s.type) bad(`${id}.${s.key}: setting missing type`);
    if (!s.label) bad(`${id}.${s.key}: setting missing label`);
    if (s.type === 'select') {
      if (!Array.isArray(s.options) || s.options.length === 0) bad(`${id}.${s.key}: select missing options`);
      for (const o of s.options || []) {
        if (typeof o.value !== 'string' && typeof o.value !== 'number' && typeof o.value !== 'boolean') {
          bad(`${id}.${s.key}: option missing value`);
        }
        if (!o.label) bad(`${id}.${s.key}.${o.value}: option missing label`);
      }
    }
  }
}
ok(`tool registry validated (${config.tools.length} tools)`);

// 3) every tool HTML in public/tools has a config entry (warn only)
try {
  const toolPages = readdirSync(path.join(PUB, 'tools')).filter(f => f.endsWith('.html'));
  for (const f of toolPages) {
    const page = `/tools/${f}`;
    const found = config.tools.some(t => t.page === page);
    if (!found) warn(`tool page has no config entry: ${page}`);
  }
  ok(`checked ${toolPages.length} tool pages`);
} catch (e) {
  bad(`could not read public/tools: ${e.message}`);
}

// 4) service worker precache references real files
try {
  const sw = readFileSync(path.join(PUB, 'sw.js'), 'utf8');
  const match = sw.match(/const SHELL\s*=\s*\[([\s\S]*?)\];/);
  if (!match) {
    bad('sw.js: could not find SHELL array');
  } else {
    const entries = [...match[1].matchAll(/'([^']+)'/g)].map(m => m[1]);
    let missing = 0;
    for (const entry of entries) {
      const disk = entry === '/' ? path.join(PUB, 'index.html') : path.join(PUB, entry.replace(/^\//, ''));
      if (!existsSync(disk)) { bad(`sw.js precache missing file: ${entry}`); missing++; }
    }
    ok(`sw.js precache entries exist (${entries.length} entries, ${missing} missing)`);

    if (!entries.includes('/js/tool-common.js')) bad('sw.js SHELL missing shared tool helpers: /js/tool-common.js');
    // ensure all available/beta tool pages and their JS are precached
    for (const tool of config.tools) {
      if ((tool.status === 'available' || tool.status === 'beta') && tool.page) {
        if (!entries.includes(tool.page)) bad(`sw.js SHELL missing tool page: ${tool.page}`);
        const js = `/js/${tool.id}.js`;
        const jsDisk = path.join(PUB, 'js', `${tool.id}.js`);
        if (existsSync(jsDisk) && !entries.includes(js)) bad(`sw.js SHELL missing tool js: ${js}`);
      }
    }
  }
} catch (e) {
  bad(`sw.js read failed: ${e.message}`);
}

// 5) i18n basic sanity
try {
  const i18n = readFileSync(path.join(PUB, 'js', 'i18n.js'), 'utf8');
  if (!i18n.includes("en: {")) bad('i18n.js missing en block');
  if (!i18n.includes("bn: {")) bad('i18n.js missing bn block');
  // Check for obviously broken mojibake markers we fixed
  const badMarkers = ['sifatida', '설정', 'मुख्याक', 'सूचना', 'ਲੋਸ', 'उbd', 'ਯੂਐਸ'];
  for (const m of badMarkers) {
    if (i18n.includes(m) || readFileSync(path.join(ROOT, 'config/tools.json'), 'utf8').includes(m)) {
      bad(`found known-bad marker "${m}" in i18n/config`);
    }
  }
  // Check key presence: keys used in t('...') in JS should exist in en block
  // (lightweight heuristic)
  const enBlockMatch = i18n.match(/en:\s*\{([\s\S]*?)\n  \},\n  bn:/);
  const bnBlockMatch = i18n.match(/bn:\s*\{([\s\S]*?)\n  \},\n};/);
  if (enBlockMatch && bnBlockMatch) {
    const getKeys = (block) => [...block.matchAll(/^\s*'([^']+)'\s*:/gm)].map(m => m[1]);
    const enKeyList = getKeys(enBlockMatch[1]);
    const bnKeyList = getKeys(bnBlockMatch[1]);
    const enKeys = new Set(enKeyList);
    const bnKeys = new Set(bnKeyList);
    for (const [label, list] of [['en', enKeyList], ['bn', bnKeyList]]) {
      const seen = new Set();
      for (const key of list) {
        if (seen.has(key)) bad(`i18n duplicate ${label} key: ${key}`);
        seen.add(key);
      }
    }
    const missingBn = [...enKeys].filter(k => !bnKeys.has(k)).sort();
    const missingEn = [...bnKeys].filter(k => !enKeys.has(k)).sort();
    if (missingBn.length) for (const key of missingBn) bad(`i18n missing bn key: ${key}`);
    if (missingEn.length) for (const key of missingEn) bad(`i18n missing en key: ${key}`);
    const jsDir = path.join(PUB, 'js');
    const jsFiles = readdirSync(jsDir).filter(f => f.endsWith('.js'));
    for (const f of jsFiles) {
      const src = readFileSync(path.join(jsDir, f), 'utf8');
      if (/renderControls\([^\n]*,\s*\(\s*key\s*,\s*val\s*\)\s*=>/.test(src)) {
        bad(`${f}: renderControls callback must be passed in { onChange } options`);
      }
      for (const m of src.matchAll(/from\s+['\"](\.\/[^'\"]+)['\"]/g)) {
        const dep = path.resolve(jsDir, m[1]);
        if (!dep.startsWith(path.resolve(jsDir) + path.sep)) bad(`${f}: relative import escapes public/js: ${m[1]}`);
        else if (!existsSync(dep)) bad(`${f}: relative import file missing: ${m[1]}`);
      }
    }
    const usedKeys = new Set();
    for (const f of jsFiles) {
      const src = readFileSync(path.join(PUB, 'js', f), 'utf8');
      for (const m of src.matchAll(/\bt\(\s*'([^']+)'/g)) usedKeys.add(m[1]);
    }
    // also scan tool html
    const toolPages = readdirSync(path.join(PUB, 'tools')).filter(f => f.endsWith('.html'));
    for (const f of toolPages) {
      const src = readFileSync(path.join(PUB, 'tools', f), 'utf8');
      for (const m of src.matchAll(/data-i18n(?:-[a-z-]+)?="([^"]+)"/g)) usedKeys.add(m[1]);
    }
    const indexHtml = readFileSync(path.join(PUB, 'index.html'), 'utf8');
    for (const m of indexHtml.matchAll(/data-i18n(?:-[a-z-]+)?="([^"]+)"/g)) usedKeys.add(m[1]);
    const roadmapHtml = readFileSync(path.join(PUB, 'roadmap.html'), 'utf8');
    for (const m of roadmapHtml.matchAll(/data-i18n(?:-[a-z-]+)?="([^"]+)"/g)) usedKeys.add(m[1]);

    const missing = [...usedKeys].filter(k => !enKeys.has(k)).sort();
    if (missing.length) {
      for (const k of missing) bad(`i18n missing en key: ${k}`);
    } else {
      ok(`i18n keys OK (${usedKeys.size} keys referenced, ${enKeys.size} en keys defined)`);
    }
  } else {
    warn('could not parse en block for key check');
  }
} catch (e) {
  bad(`i18n check failed: ${e.message}`);
}

// 6) basic static file existence
for (const rel of ['public/index.html', 'public/roadmap.html', 'public/css/app.css', 'server.js']) {
  if (!existsSync(path.join(ROOT, rel))) bad(`missing required file: ${rel}`);
}
ok('core static files exist');

console.log('');
console.log(`Validation: ${errors.length} error(s), ${warns.length} warning(s)`);
if (warns.length) {
  for (const w of warns) console.log(`  warn: ${w}`);
}
if (errors.length) {
  for (const e of errors) console.log(`  error: ${e}`);
  process.exit(1);
}
console.log('PASS validation');
