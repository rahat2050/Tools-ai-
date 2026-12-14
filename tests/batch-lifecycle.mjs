import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';

test('batch locks controls and restores them after success or callback failure', async () => {
  const dom = new JSDOM('<aside class="side"><input id="setting"><button id="resetBtn">Reset</button><button id="already" disabled>Disabled</button></aside><button id="batchRunBtn">Run</button><button id="batchZipBtn">Zip</button><div id="batchProgress"></div><div id="batchGrid"></div>', {url:'http://localhost/'});
  const originalDoc = globalThis.document, originalURL = globalThis.URL;
  globalThis.document = dom.window.document;
  globalThis.URL = dom.window.URL;
  globalThis.URL.revokeObjectURL = () => {};
  try {
    const {batch, runBatch, renderBatchGrid, resetBatch} = await import('../public/js/batch.js?lifecycle');
    let release;
    const gate = new Promise(resolve => { release = resolve; });
    batch.items = [{ name:'one.png', bitmap:{close(){}}, status:'queued' }];
    batch.processFn = async () => { await gate; return {blobUrl:'blob:one', downloadName:'one.png'}; };
    batch.onProgress = () => renderBatchGrid(document.querySelector('#batchGrid'));
    batch.onComplete = () => renderBatchGrid(document.querySelector('#batchGrid'));
    const running = runBatch();
    assert.equal(batch.running, true);
    assert.equal(document.querySelector('#setting').disabled, true);
    assert.equal(document.querySelector('#batchRunBtn').disabled, true);
    assert.equal(document.querySelector('#batchZipBtn').disabled, true);
    release(); await running;
    assert.equal(batch.running, false);
    assert.equal(document.querySelector('#setting').disabled, false);
    assert.equal(document.querySelector('#batchRunBtn').disabled, false);
    assert.equal(document.querySelector('#already').disabled, true, 'preexisting disabled state preserved');
    assert.equal(document.querySelectorAll('#batchGrid a[download]').length,1);
    document.querySelector('#setting').dispatchEvent(new dom.window.Event('input', {bubbles:true}));
    assert.equal(document.querySelectorAll('#batchGrid a[download]').length,0);
    assert.equal(batch.items[0].status,'queued');
    assert.match(document.querySelector('#batchProgress').textContent,/Run the batch again/);
    batch.onProgress = () => { throw new Error('observer failure'); };
    batch.onComplete = null;
    await assert.rejects(runBatch(), /observer failure/);
    assert.equal(batch.running,false);
    assert.equal(document.querySelector('#setting').disabled,false);
    assert.equal(document.querySelector('#already').disabled,true);
    resetBatch();
  } finally {
    globalThis.document = originalDoc;
    globalThis.URL = originalURL;
    dom.window.close();
  }
});

test('batch retains files and thumbnails, but only one decoded bitmap at a time', async () => {
  const dom = new JSDOM('<aside class="side"></aside><button id="batchRunBtn"></button><button id="batchZipBtn"></button><div id="batchGrid"></div>', {url:'http://localhost/'});
  const saved = new Map();
  const set = (key, value) => { saved.set(key, Object.getOwnPropertyDescriptor(globalThis, key)); Object.defineProperty(globalThis,key,{value,configurable:true,writable:true}); };
  let live = 0, maxLive = 0, created = 0, closed = 0;
  try {
    set('document', dom.window.document);
    set('URL', dom.window.URL);
    globalThis.URL.revokeObjectURL = () => {};
    set('createImageBitmap', async file => {
      created++; live++; maxLive = Math.max(maxLive, live);
      let done = false;
      return {width:2000,height:2000,name:file.name,close() { if (!done) { done = true; live--; closed++; } }};
    });
    dom.window.HTMLCanvasElement.prototype.getContext = () => ({drawImage(){}});
    dom.window.HTMLCanvasElement.prototype.toDataURL = () => 'data:image/png;base64,AA==';
    const {batch, loadBatchFiles, runBatch, resetBatch} = await import('../public/js/batch.js?lazy-decode');
    const files = Array.from({length:12},(_,i) => ({name:`${i}.png`,type:'image/png'}));
    const items = await loadBatchFiles(files);
    assert.equal(items.length,12);
    assert.equal(live,0,'all thumbnail decodes are closed');
    assert.ok(items.every(item => item.file && item.bitmap === null));
    batch.processFn = async item => {
      assert.equal(live,1);
      assert.ok(item.bitmap);
      if (item.name === '4.png') throw new Error('intentional failure');
      return {blobUrl:'blob:result'};
    };
    const originalError = console.error; console.error = () => {};
    try { await runBatch(); } finally { console.error = originalError; }
    assert.equal(live,0,'processing bitmaps are closed even on failure');
    assert.equal(maxLive,1);
    assert.equal(items[4].status,'error');
    assert.equal(items.filter(item => item.status === 'done').length,11);
    assert.equal(created,24);
    assert.equal(closed,24);
    assert.ok(items.every(item => item.bitmap === null));
    resetBatch();
  } finally {
    dom.window.close();
    for (const [key, descriptor] of saved) { if (descriptor) Object.defineProperty(globalThis,key,descriptor); else delete globalThis[key]; }
  }
});
