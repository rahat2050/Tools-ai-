import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';

const wait = (ms = 0) => new Promise((resolve) => setTimeout(resolve, ms));

test('Job Center keeps progress, terminal failures, and dismiss/reopen state locally', async () => {
  const dom = new JSDOM(`<!doctype html><html><body>
    <header class="site"><nav><button id="settingsBtn">Settings</button></nav></header>
  </body></html>`, { url: 'http://localhost/tools/compress.html', pretendToBeVisual: true });
  const win = dom.window;
  const saved = new Map();
  const expose = (key, value) => {
    if (!saved.has(key)) saved.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, { value, configurable: true, writable: true });
  };
  for (const key of ['window', 'document', 'localStorage', 'navigator', 'CustomEvent', 'MutationObserver', 'HTMLElement', 'Element']) {
    expose(key, key === 'window' ? win : win[key]);
  }

  try {
    const api = await import('../public/js/job-center.js?job-center-test');
    await wait(5);
    const id = api.startJob({ toolName: 'Image Compressor', page: '/tools/compress.html', kind: 'batch', count: 4 });
    api.updateJobProgress(id, { completed: 2, total: 4, current: 'two.png' });
    let job = api.getJobs()[0];
    assert.equal(job.status, 'running');
    assert.equal(job.progress, 50);
    assert.equal(job.current, 'two.png');
    assert.equal(document.querySelector('.job-progress').getAttribute('aria-valuenow'), '50');

    api.failJob(id, 'one item failed', { completed: 3, total: 4, progress: 100 });
    job = api.getJobs()[0];
    assert.equal(job.status, 'error');
    assert.equal(job.error, 'one item failed');
    assert.equal(document.querySelector('.job-card').classList.contains('error'), true);

    api.dismissJob(id);
    await wait();
    assert.equal(api.getJobs()[0].dismissed, true);
    assert.equal(document.querySelector('.job-card').classList.contains('is-dismissed'), true);
    assert.equal(document.querySelector('.job-visibility').textContent, 'Reopen');

    api.reopenJob(id);
    await wait();
    assert.equal(api.getJobs()[0].dismissed, false);
    assert.equal(document.querySelector('.job-visibility').textContent, 'Dismiss');

    const stored = JSON.parse(win.localStorage.getItem('toolsai.jobs.v1'));
    assert.equal(stored[0].source, undefined, 'job records contain no source payload');
    assert.equal(stored[0].output, undefined, 'job records contain no output payload');
    api.clearJobs();
    assert.deepEqual(api.getJobs(), []);
  } finally {
    dom.window.close();
    for (const [key, descriptor] of saved) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else delete globalThis[key];
    }
  }
});
