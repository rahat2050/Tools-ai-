import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { createInferenceAdmission } from '../inference-admission.js';

const deferred = () => {
  let resolve;
  const promise = new Promise(r => { resolve = r; });
  return { promise, resolve };
};
function fakeResponse() {
  const response = new EventEmitter();
  response.writableEnded = false;
  return response;
}

test('timeout replies but retains admission until the actual operation settles', async () => {
  const reply = deferred(), gate = deferred();
  const admit = createInferenceAdmission({
    maxRequests:1, timeoutMs:20,
    onBusy:() => 503,
    onError:(_res, error) => { reply.resolve(error.code); return error.code; },
  });
  let signal;
  const first = admit({}, fakeResponse(), async work => { signal = work.signal; return work.run(gate.promise); });
  // Ref'ed timer keeps the unit test process alive while the timeout itself is unref'ed.
  const keeper = setTimeout(() => {}, 500);
  try {
    assert.equal(await reply.promise, 504);
    assert.equal(signal.aborted, true);
    assert.equal(await admit({}, fakeResponse(), async () => 200), 503);
    gate.resolve('done');
    assert.equal(await first, 504);
    assert.equal(await admit({}, fakeResponse(), async () => 200), 200);
  } finally { clearTimeout(keeper); gate.resolve(); }
});

test('client disconnect signals cancellation and retains the slot until work finishes', async () => {
  const gate = deferred(), response = fakeResponse();
  const admit = createInferenceAdmission({ maxRequests:1, timeoutMs:1000, onBusy:() => 503, onError:() => 500 });
  let signal;
  const first = admit({}, response, async work => { signal = work.signal; return work.run(gate.promise); });
  response.emit('close');
  assert.equal(signal.aborted, true);
  assert.equal(await admit({}, fakeResponse(), async () => 200), 503);
  gate.resolve(200);
  assert.equal(await first, 200);
  assert.equal(await admit({}, fakeResponse(), async () => 200), 200);
});
