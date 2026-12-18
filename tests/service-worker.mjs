import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

test('service worker activation removes only old app-owned caches', async () => {
  const events = new Map(), deleted = [];
  const source = readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8');
  const versionMatch = source.match(/SHELL_VERSION = '([^']+)'/);
  assert.ok(versionMatch, 'sw.js must declare SHELL_VERSION');
  const currentShellCache = 'toolsai-shell-' + versionMatch[1];
  const context = {
    self: { addEventListener: (event, listener) => events.set(event,listener), clients: { claim: async () => {} } },
    caches: { keys: async () => ['toolsai-shell-v1', currentShellCache, 'toolsai-runtime-v1', 'toolsai-model-v1', 'another-app-cache'], delete: async key => deleted.push(key) },
    location: { origin:'http://localhost' },
  };
  vm.runInNewContext(source,context);
  let activation;
  events.get('activate')({waitUntil: promise => { activation = promise; }});
  await activation;
  assert.deepEqual(deleted,['toolsai-shell-v1']);
});

test('browser model integrity constants match the server manifest', () => {
  const source = readFileSync(new URL('../public/js/store.js', import.meta.url),'utf8');
  const manifest = JSON.parse(readFileSync(new URL('../v1/manifest.json', import.meta.url)));
  assert.equal(Number(source.match(/MODEL_SIZE = (\d+)/)[1]),manifest.models['isnet-small'].size);
  assert.equal(source.match(/MODEL_SHA256 = '([a-f\d]+)'/)[1],manifest.models['isnet-small'].sha256);
});
