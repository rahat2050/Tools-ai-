/**
 * Registry / module invariants (zero dependencies, runs in CI).
 *
 * Guards the class of bugs found in the 2026-12 audit:
 *  - a tool with no `page` (dashboard links to "undefined")
 *  - a schema setting without default / min / max / options
 *  - duplicate tool ids or duplicate setting keys
 *  - i18n keys used by the UI but missing from a language
 *  - ES module imports that name a symbol the target module does not export
 */
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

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

/* ---- i18n completeness ---- */
const i18n = readFileSync(path.join(ROOT, 'public', 'js', 'i18n.js'), 'utf8');
const used = new Set();
for (const file of readdirSync(path.join(ROOT, 'public', 'js'))) {
  const src = readFileSync(path.join(ROOT, 'public', 'js', file), 'utf8');
  for (const m of src.matchAll(/\bt\('([^']+)'/g)) used.add(m[1]);
  for (const m of src.matchAll(/setStatus\('([^']+)'/g)) used.add(m[1]);
}
for (const file of readdirSync(path.join(ROOT, 'public', 'tools'))) {
  const src = readFileSync(path.join(ROOT, 'public', 'tools', file), 'utf8');
  for (const m of src.matchAll(/data-i18n="([^"]+)"/g)) used.add(m[1]);
}
const missing = [...used].filter((k) => !new RegExp(`'${k.replace('.', '\\.')}'`).test(i18n));
if (missing.length) errors.push('i18n keys used but not defined: ' + missing.join(', '));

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
