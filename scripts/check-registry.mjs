/**
 * Registry / module invariants (zero dependencies, runs in CI).
 *
 * Guards the class of bugs found in the 2026-12 audit:
 *  - a tool with no `page` (dashboard links to "undefined")
 *  - a schema setting without default / min / max / options
 *  - duplicate tool ids or duplicate setting keys
 *  - i18n keys used by the UI but missing from a language (checked PER LOCALE:
 *    every used key — including keys passed indirectly, e.g. mkRow('global.x')
 *    — must exist in both `en` and `bn`, and the bn value must actually
 *    contain Bengali text)
 *  - i18n keys defined but never referenced anywhere (dead weight)
 *  - hardcoded user-facing toast strings (they bypass i18n; use t('…'))
 *  - data-i18n-* attributes the sweep does not apply
 *  - ES module imports that name a symbol the target module does not export
 */
import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { STRINGS } from '../public/js/i18n.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const errors = [];
const registry = JSON.parse(readFileSync(path.join(ROOT, 'config', 'tools.json'), 'utf8'));

/* ---- tools ---- */
const ids = new Set();
for (const tool of registry.tools) {
  if (ids.has(tool.id)) errors.push(`duplicate tool id: ${tool.id}`);
  ids.add(tool.id);
  for (const field of ['name', 'nameBn', 'description', 'descriptionBn', 'icon', 'status']) {
    if (!tool[field]) errors.push(`${tool.id}: missing ${field}`);
  }
  if (!tool.page) errors.push(`${tool.id}: no page — the dashboard would link to "undefined"`);
  else if (!existsSync(path.join(ROOT, 'public', tool.page))) errors.push(`${tool.id}: page ${tool.page} does not exist`);
  const keys = new Set();
  for (const s of tool.settings || []) {
    if (keys.has(s.key)) errors.push(`${tool.id}: duplicate setting key ${s.key}`);
    keys.add(s.key);
    if (s.default === undefined) errors.push(`${tool.id}.${s.key}: no default`);
    if (s.type === 'slider' && [s.min, s.max, s.step].some((v) => v === undefined)) errors.push(`${tool.id}.${s.key}: slider without min/max/step`);
    if (s.type === 'select' && !Array.isArray(s.options)) errors.push(`${tool.id}.${s.key}: select without options`);
    if (!s.label || !s.labelBn) errors.push(`${tool.id}.${s.key}: missing label/labelBn`);
  }
}

/* ---- i18n completeness (per locale) ---- */
const { en, bn } = STRINGS; // importing i18n.js also runs its bn `XBn` normalisation
const used = new Set();
for (const file of readdirSync(path.join(ROOT, 'public', 'js'))) {
  // strip block comments first: they contain examples like t('X') that are not usages
  const src = readFileSync(path.join(ROOT, 'public', 'js', file), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  for (const m of src.matchAll(/\bt\('([^']+)'/g)) used.add(m[1]);
  for (const m of src.matchAll(/\bsetStatus\('([^']+)'/g)) used.add(m[1]);
  for (const m of src.matchAll(/\bnotifyStatus\('([^']+)'/g)) used.add(m[1]);
  src.split('\n').forEach((line, i) => {
    const where = `${file}:${i + 1}`;
    if (/\btoast\(\s*['"`]/.test(line)) errors.push(`${where}: hardcoded toast string — route it through t('…')`);
    else if (/\btoast\(/.test(line) && /\|\|\s*['"`]/.test(line)) errors.push(`${where}: hardcoded toast fallback — route it through t('…')`);
    else if (/\btoast\(/.test(line) && /'bn'\s*\?/.test(line)) errors.push(`${where}: inline locale ternary in toast — use t('…')`);
  });
}
for (const dir of [path.join(ROOT, 'public'), path.join(ROOT, 'public', 'tools')]) {
  for (const file of readdirSync(dir)) {
    if (!file.endsWith('.html')) continue;
    const src = readFileSync(path.join(dir, file), 'utf8');
    for (const m of src.matchAll(/data-i18n(?:-([a-z]+))?="([^"]+)"/g)) {
      const suffix = m[1] || '';
      if (suffix && suffix !== 'aria') {
        errors.push(`${file}: unsupported data-i18n-${suffix} — the sweep only applies data-i18n and data-i18n-aria`);
      }
      used.add(m[2]);
    }
  }
}
// Keys passed indirectly (mkRow('global.language'), ['dark', 'global.theme.dark'],
// …) never show up in t('…') scans. Any dotted literal that matches an existing
// key counts as a reference and must therefore exist in BOTH locales.
const dotted = new Set();
for (const dir of [path.join(ROOT, 'public', 'js'), path.join(ROOT, 'public'), path.join(ROOT, 'public', 'tools')]) {
  for (const file of readdirSync(dir)) {
    if (!/\.(js|html)$/.test(file) || /^i18n\./.test(file)) continue;
    const src = readFileSync(path.join(dir, file), 'utf8');
    for (const m of src.matchAll(/'([a-z][a-z0-9]*(?:\.[a-z0-9]+)+)'/g)) dotted.add(m[1]);
    for (const m of src.matchAll(/"([a-z][a-z0-9]*(?:\.[a-z0-9]+)+)"/g)) dotted.add(m[1]);
  }
}
for (const k of dotted) if (k in en || k in bn) used.add(k);

const missingEn = [...used].filter((k) => !(k in en));
if (missingEn.length) errors.push('i18n keys used but missing from the EN locale: ' + missingEn.join(', '));
const missingBn = [...used].filter((k) => !(k in bn));
if (missingBn.length) errors.push('i18n keys used but missing from the BN locale: ' + missingBn.join(', '));
// A used key whose bn value has no Bengali script while the en value has Latin
// letters is almost certainly untranslated. Add to LATIN_ONLY_OK only when a
// Latin-only bn value is genuinely correct (e.g. a proper noun).
const LATIN_ONLY_OK = new Set([]);
const untranslated = [...used].filter(
  (k) => k in en && k in bn && /[A-Za-z]/.test(en[k]) && !/[\u0980-\u09ff]/.test(bn[k]) && !LATIN_ONLY_OK.has(k),
);
if (untranslated.length) {
  errors.push('i18n keys whose BN value contains no Bengali text (likely untranslated): ' + untranslated.join(', '));
}

/* ---- dead i18n keys: defined but never referenced outside the locale files ---- */
const corpusParts = [];
const collectCorpus = (dir) => {
  for (const name of readdirSync(dir)) {
    const p = path.join(dir, name);
    if (statSync(p).isDirectory()) {
      if (/vendor$/.test(p)) continue;
      collectCorpus(p);
    } else if (/\.(js|html|mjs|css|webmanifest)$/.test(name) && !/^i18n\./.test(name)) {
      let s = readFileSync(p, 'utf8');
      if (/\.(js|mjs)$/.test(name)) s = s.replace(/\/\*[\s\S]*?\*\//g, '');
      corpusParts.push(s);
    }
  }
};
collectCorpus(path.join(ROOT, 'public'));
for (const f of ['server.js', 'inference-admission.js', 'tile-utils.js', 'package.json']) {
  corpusParts.push(readFileSync(path.join(ROOT, f), 'utf8'));
}
for (const dir of ['scripts', 'tests']) {
  for (const name of readdirSync(path.join(ROOT, dir))) {
    if (/\.(mjs|js)$/.test(name)) corpusParts.push(readFileSync(path.join(ROOT, dir, name), 'utf8'));
  }
}
const corpus = corpusParts.join('\n');
// Escape hatch: keys kept on purpose without a current reference (rare).
const UNUSED_OK = new Set([]);
const dead = [...new Set([...Object.keys(en), ...Object.keys(bn)])].filter(
  (k) => !UNUSED_OK.has(k) && !corpus.includes(k),
);
if (dead.length) errors.push('i18n keys defined but never referenced (dead weight): ' + dead.join(', '));

/* ---- ES module imports resolve to real exports ---- */
for (const file of readdirSync(path.join(ROOT, 'public', 'js'))) {
  const src = readFileSync(path.join(ROOT, 'public', 'js', file), 'utf8');
  for (const m of src.matchAll(/import\s*\{([^}]+)\}\s*from\s*'\.\/([^']+)'/g)) {
    const target = path.join(ROOT, 'public', 'js', m[2]);
    if (!existsSync(target)) { errors.push(`${file}: imports missing module ${m[2]}`); continue; }
    const tsrc = readFileSync(target, 'utf8');
    for (const raw of m[1].split(',')) {
      const name = raw.trim().split(' as ')[0].trim();
      if (!name) continue;
      const exported =
        new RegExp(`export\\s+(async\\s+)?(function|const|let|var|class)\\s+${name}\\b`).test(tsrc) ||
        new RegExp(`export\\s*\\{[^}]*\\b${name}\\b`).test(tsrc);
      if (!exported) errors.push(`${file}: imports {${name}} from ${m[2]} but it is not exported`);
    }
  }
}

if (errors.length) {
  console.error(`FAIL ${errors.length} invariant(s):`);
  for (const e of errors) console.error('  -', e);
  process.exit(1);
}
console.log('PASS registry, i18n and import invariants');
