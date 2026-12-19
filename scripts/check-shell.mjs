#!/usr/bin/env node
/**
 * Assert that the shared document shell is present on every shipped page and
 * that static data-i18n fallbacks agree with their English registry values.
 * Page-specific nav labels and footer copy intentionally remain distinct.
 */
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { STRINGS } from '../public/js/i18n.js';
import roadmapEn from '../public/js/roadmap-data.en.js';
import roadmapBn from '../public/js/roadmap-data.bn.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const pages = [
  'public/index.html',
  'public/roadmap.html',
  'public/privacy.html',
  'public/faq.html',
  'public/about.html',
  'public/api-docs.html',
  'public/404.html',
  ...readdirSync(path.join(ROOT, 'public/tools'))
    .filter((name) => name.endsWith('.html'))
    .sort()
    .map((name) => `public/tools/${name}`),
];
const failures = [];
const fail = (file, message) => failures.push(`${file}: ${message}`);
const has = (src, re) => re.test(src);

if (roadmapEn.length !== roadmapBn.length) fail('roadmap-data', 'EN/BN section counts differ');
for (let i = 0; i < Math.max(roadmapEn.length, roadmapBn.length); i++) {
  const en = roadmapEn[i];
  const bn = roadmapBn[i];
  if (!en || !bn) continue;
  if (en.version !== bn.version || en.status !== bn.status || en.items.length !== bn.items.length) {
    fail('roadmap-data', `section ${i + 1} structure differs between EN and BN`);
    continue;
  }
  for (let j = 0; j < en.items.length; j++) {
    const enItem = en.items[j];
    const bnItem = bn.items[j];
    if (enItem.status !== bnItem.status || !enItem.title || !enItem.detail || !bnItem.title || !bnItem.detail) {
      fail('roadmap-data', `section ${i + 1}, item ${j + 1} has missing/misaligned content`);
    } else if (!/[\u0980-\u09FF]/.test(bnItem.title + bnItem.detail)) {
      fail('roadmap-data', `section ${i + 1}, item ${j + 1} lacks Bengali script`);
    }
  }
}

function decodeEntities(text) {
  return text
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([\da-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)));
}

function localizedElements(src) {
  const out = [];
  const opening = /<([a-z][\w:-]*)\b([^>]*\bdata-i18n="([^"]+)"[^>]*)>/gi;
  const voidTags = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr']);
  for (const match of src.matchAll(opening)) {
    const tag = match[1].toLowerCase();
    if (voidTags.has(tag)) continue;
    const start = match.index + match[0].length;
    const tagRe = new RegExp(`<\\/?${tag}\\b[^>]*>`, 'gi');
    tagRe.lastIndex = start;
    let depth = 1;
    let end = -1;
    let token;
    while ((token = tagRe.exec(src))) {
      const closing = /^<\//.test(token[0]);
      if (closing) depth--;
      else if (!/\/\s*>$/.test(token[0])) depth++;
      if (depth === 0) { end = token.index; break; }
    }
    if (end < 0) continue;
    const inner = src.slice(start, end).replace(/<!--[\s\S]*?-->/g, '').replace(/<[^>]*>/g, '');
    out.push({ key: match[3], text: decodeEntities(inner).replace(/\s+/g, ' ').trim() });
  }
  return out;
}

for (const relative of pages) {
  const file = relative.replace(/^public\//, '');
  const src = readFileSync(path.join(ROOT, relative), 'utf8');
  const required = [
    ['HTML5 doctype', /<!doctype html>/i],
    ['English default document language', /<html\b[^>]*\blang="en"/i],
    ['viewport metadata', /<meta\s+name="viewport"/i],
    ['description metadata', /<meta\s+name="description"/i],
    ['theme color metadata', /<meta\s+name="theme-color"\s+content="#0f766e"/i],
    ['web app manifest link', /<link\s+rel="manifest"/i],
    ['skip link to main', /<a\b[^>]*class="skip-link"[^>]*href="#main"/i],
    ['main landmark with id=main', /<main\b[^>]*\bid="main"/i],
    ['labelled main navigation', /<nav\b[^>]*aria-label="Main navigation"/i],
    ['language toggle', /<button\b[^>]*id="langBtn"/i],
    ['theme toggle', /<button\b[^>]*id="themeBtn"/i],
    ['toast region', /<div\b[^>]*id="toasts"/i],
    ['site footer', /<footer\b[^>]*class="site"/i],
    ['privacy link', /<a\b[^>]*href="\/privacy\.html"[^>]*data-i18n="footer\.privacy"/i],
    ['FAQ link', /<a\b[^>]*href="\/faq\.html"[^>]*data-i18n="footer\.faq"/i],
    ['About link', /<a\b[^>]*href="\/about\.html"[^>]*data-i18n="footer\.about"/i],
    ['API docs link', /<a\b[^>]*href="\/api-docs\.html"[^>]*data-i18n="footer\.api"/i],
  ];
  for (const [label, pattern] of required) if (!has(src, pattern)) fail(file, `missing ${label}`);

  const isTool = relative.startsWith('public/tools/');
  if (isTool) {
    if (!/id="statusLine"/.test(src)) fail(file, 'tool shell missing #statusLine');
    if (!/id="progress"/.test(src)) fail(file, 'tool shell missing #progress');
  }

  const footerMatches = [...src.matchAll(/<footer\b[^>]*class="site"[^>]*>[\s\S]*?<\/footer>/gi)];
  if (footerMatches.length !== 1) fail(file, `expected one site footer, found ${footerMatches.length}`);
  for (const { key, text } of localizedElements(src)) {
    const expected = STRINGS.en[key];
    if (expected === undefined) fail(file, `data-i18n key ${JSON.stringify(key)} is absent from English locale`);
    else if (text && text !== expected.replace(/\s+/g, ' ').trim()) {
      fail(file, `data-i18n="${key}" fallback differs from English locale`);
    }
  }
}

if (failures.length) {
  console.error(`FAIL shell consistency (${failures.length} issue${failures.length === 1 ? '' : 's'}):`);
  for (const issue of failures) console.error(`  - ${issue}`);
  process.exit(1);
}
console.log(`PASS shared shell and English fallbacks on ${pages.length} pages`);
