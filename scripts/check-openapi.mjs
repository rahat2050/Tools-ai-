#!/usr/bin/env node
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const spec = JSON.parse(readFileSync(path.join(root, 'public/openapi.json'), 'utf8'));
assert.equal(spec.openapi, '3.1.0', 'OpenAPI version');
assert.equal(spec.info.version, JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8')).version, 'spec version matches package version');

const operations = [];
for (const [route, methods] of Object.entries(spec.paths || {})) {
  assert.ok(route.startsWith('/'), `absolute route path: ${route}`);
  for (const [method, operation] of Object.entries(methods)) {
    assert.ok(['get', 'post', 'delete'].includes(method), `supported HTTP method ${method} ${route}`);
    assert.ok(operation.operationId && operation.summary && operation.responses, `documented operation ${method} ${route}`);
    operations.push(operation.operationId);
  }
}
assert.equal(new Set(operations).size, operations.length, 'operationIds are unique');
const blur = spec.paths['/api/infer/face-blur']?.post;
assert.equal(blur?.deprecated, true, 'Face / Plate Blur remains deprecated/validation-only');
assert.match(blur.description, /do not rely on this endpoint/i, 'privacy warning must remain explicit');
for (const route of ['/api/health', '/api/tools', '/api/infer/remove-bg', '/api/infer/remove-bg/batch', '/api/infer/upscale', '/api/fetch-image']) {
  assert.ok(spec.paths[route], `required public endpoint documented: ${route}`);
}
console.log(`PASS OpenAPI ${spec.openapi}: ${operations.length} operations, unique IDs and gated privacy endpoint`);
