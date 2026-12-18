import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const toolsDir = new URL('../public/tools/', import.meta.url);

test('tool pages expose shared mobile action rows without changing tool behavior', () => {
  const pages = readdirSync(toolsDir).filter((name) => name.endsWith('.html'));
  assert.equal(pages.length, 15);
  for (const name of pages) {
    const html = readFileSync(join(toolsDir.pathname, name), 'utf8');
    if (name === 'convert.html') {
      assert.match(html, /\/js\/convert\.js/, 'converter keeps its dedicated workflow');
      continue;
    }
    assert.match(html, /\/css\/result-focus\.css/, `${name} needs shared result styles`);
    assert.match(html, /\/js\/result-focus\.js/, `${name} needs shared result behavior`);
    assert.match(html, /class="ctl-row tool-actions"/, `${name} needs a named primary action row`);
    if (html.includes('id="batchPanel"')) {
      assert.match(html, /class="ctl-row batch-actions"/, `${name} needs a named batch action row`);
    }
  }
});
