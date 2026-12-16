/* Tools AI — result handoff layer
 *
 * Tool pages intentionally keep their editing controls and previews together. This
 * small shared layer makes the handoff from "working" to "ready" explicit without
 * coupling every tool implementation to one UI helper:
 *  - shows a compact, fixed result notification;
 *  - scrolls to the finished output after an intentional Run/Apply click;
 *  - gives the preview a short, reduced-motion-safe reveal treatment; and
 *  - keeps a keyboard/screen-reader friendly View result action available.
 */
import { t } from './i18n.js';
import { recordResult } from './history.js';
import { startJob, updateJobProgress, completeJob, failJob, interruptJob } from './job-center.js';

const state = {
  dock: null,
  pendingAction: false,
  pendingTimer: null,
  scanTimer: null,
  lastSignature: '',
  dismissedSignature: '',
  target: null,
  processing: false,
  workflow: null,
  jobId: null,
  jobKind: null,
  jobTotal: 1,
};

function $(selector, root = document) {
  return root.querySelector(selector);
}

function currentToolName() {
  return $('#toolName')?.textContent?.trim() || document.title.split(' — ')[0] || 'Tools AI';
}

function currentPage() {
  return globalThis.location?.pathname || document.defaultView?.location?.pathname || '/';
}

function batchTotal() {
  return document.querySelectorAll('#batchGrid .batch-item, #batchGrid .bitem').length || 1;
}

function progressSnapshot() {
  const progress = document.querySelector('[role="progressbar"]');
  const progressValue = Number(progress?.getAttribute('aria-valuenow'));
  const cards = [...document.querySelectorAll('#batchGrid .batch-item, #batchGrid .bitem')];
  if (cards.length) {
    const completed = cards.filter((card) => card.classList.contains('done') || card.querySelector('.bstatus.done, .batch-status.done')).length;
    const terminal = cards.filter((card) => card.classList.contains('done') || card.classList.contains('error') || card.querySelector('.bstatus.done, .bstatus.error, .batch-status.done, .batch-status.error')).length;
    const current = document.querySelector('#batchGrid .bstatus:not(.done):not(.error), #batchGrid .batch-status:not(.done):not(.error)')?.textContent?.trim() || '';
    return { total: cards.length, completed, progress: terminal === cards.length ? 100 : (completed / cards.length) * 100, current };
  }
  return {
    total: 1,
    completed: Number.isFinite(progressValue) && progressValue >= 100 ? 1 : 0,
    progress: Number.isFinite(progressValue) ? Math.max(0, Math.min(100, progressValue)) : 0,
    current: $('#statusLine')?.textContent?.trim() || '',
  };
}

function beginJob(button, countOverride = 0) {
  if (state.jobId && state.processing) return;
  const isBatch = button?.id === 'batchRunBtn' || button?.dataset.jobKind === 'batch';
  const isMetadata = Boolean(document.getElementById('infoGrid'));
  state.jobTotal = isBatch ? batchTotal() : isMetadata ? Math.max(1, Number(countOverride) || 1) : 1;
  state.jobKind = isBatch || (isMetadata && state.jobTotal > 1) ? 'batch' : isMetadata ? 'metadata' : 'image';
  state.jobId = startJob({
    toolName: currentToolName(),
    page: currentPage(),
    kind: state.jobKind,
    count: state.jobTotal,
  });
  updateJobProgress(state.jobId, { progress: 0, completed: 0, total: state.jobTotal });
}

function syncJobProgress() {
  if (!state.jobId || !state.processing) return;
  const snapshot = progressSnapshot();
  updateJobProgress(state.jobId, snapshot);
}

function finishJob(output) {
  if (!state.jobId) return;
  const cards = output.kind === 'batch'
    ? [...output.target.querySelectorAll('.batch-item, .bitem')]
    : [];
  const count = output.kind === 'batch'
    ? cards.filter((card) => card.classList.contains('done') || card.querySelector('.bstatus.done, .batch-status.done')).length || state.jobTotal
    : 1;
  const failed = cards.filter((card) => card.classList.contains('error') || card.querySelector('.bstatus.error, .batch-status.error')).length;
  if (failed) failJob(state.jobId, t('jobs.partialDetail', { ok: count, total: cards.length || state.jobTotal }), { total: cards.length || state.jobTotal, count: cards.length || state.jobTotal, completed: count, progress: 100 });
  else completeJob(state.jobId, { total: count, count, completed: count });
  state.jobId = null;
  state.jobKind = null;
  state.jobTotal = 1;
}

function failCurrentJob(error) {
  if (!state.jobId) return;
  failJob(state.jobId, error || t('jobs.errorDetail'));
  state.jobId = null;
  state.jobKind = null;
  state.jobTotal = 1;
}

function interruptCurrentJob(error) {
  if (!state.jobId) return;
  interruptJob(state.jobId, error || t('jobs.interruptedDetail'));
  state.jobId = null;
  state.jobKind = null;
  state.jobTotal = 1;
}

function isVisible(el) {
  if (!el) return false;
  for (let node = el; node && node.nodeType === 1; node = node.parentElement) {
    if (node.classList.contains('hidden')) return false;
    const style = globalThis.getComputedStyle?.(node);
    if (style && (style.display === 'none' || style.visibility === 'hidden')) return false;
  }
  return true;
}

function createWorkflow() {
  const stage = document.querySelector('.stage');
  const anchor = document.getElementById('dropzone');
  if (!stage || !anchor || document.getElementById('workflowStrip')) return;
  const nav = document.createElement('nav');
  nav.id = 'workflowStrip';
  nav.className = 'workflow-strip';
  nav.setAttribute('aria-label', t('flow.label'));
  nav.innerHTML = `
    <span class="workflow-step" data-step="1"><span class="workflow-dot">1</span><span class="workflow-label"></span></span>
    <span class="workflow-line" aria-hidden="true"></span>
    <span class="workflow-step" data-step="2"><span class="workflow-dot">2</span><span class="workflow-label"></span></span>
    <span class="workflow-line" aria-hidden="true"></span>
    <span class="workflow-step" data-step="3"><span class="workflow-dot">3</span><span class="workflow-label"></span></span>
  `;
  anchor.before(nav);
  state.workflow = nav;
  refreshWorkflowLabels();
}

function refreshWorkflowLabels() {
  if (!state.workflow) return;
  state.workflow.setAttribute('aria-label', t('flow.label'));
  const labels = [t('flow.upload'), t('flow.customize'), t('flow.result')];
  state.workflow.querySelectorAll('.workflow-label').forEach((el, index) => { el.textContent = labels[index]; });
}

function updateWorkflow(stageNumber) {
  if (!state.workflow) return;
  const active = Math.max(1, Math.min(3, stageNumber));
  state.workflow.dataset.stage = String(active);
  state.workflow.querySelectorAll('.workflow-step').forEach((step) => {
    const number = Number(step.dataset.step);
    step.classList.toggle('complete', number < active);
    step.classList.toggle('active', number === active);
    if (number === active) step.setAttribute('aria-current', 'step');
    else step.removeAttribute('aria-current');
  });
}

function workflowStageWithoutOutput() {
  return isVisible(document.getElementById('workspace')) || isVisible(document.getElementById('batchPanel')) ? 2 : 1;
}

function hasOutput(target) {
  if (!target) return false;
  if (target.id === 'infoGrid') return target.children.length > 0;
  if (target.id === 'batchPanel') {
    const cards = [...target.querySelectorAll('.batch-item, .bitem')];
    if (!cards.length) return false;
    const done = cards.filter((card) => card.classList.contains('done') || card.querySelector('.bstatus.done')).length;
    const terminal = cards.every((card) => card.classList.contains('done') || card.classList.contains('error') || card.querySelector('.bstatus.done, .bstatus.error'));
    return done > 0 && terminal;
  }
  const preview = target.querySelector('#resultPreview');
  if (preview && preview.children.length) return true;
  return Boolean(
    target.querySelector('canvas') ||
    [...target.querySelectorAll('img')].some((img) => img.getAttribute('src'))
  );
}

function findOutput() {
  const view = document.getElementById('viewResult');
  if (isVisible(view) && hasOutput(view)) return { target: view, kind: 'image' };

  const info = document.getElementById('infoGrid');
  if (isVisible(info) && hasOutput(info)) return { target: info, kind: 'metadata' };

  const batchPanel = document.getElementById('batchPanel');
  if (isVisible(batchPanel) && hasOutput(batchPanel)) return { target: batchPanel, kind: 'batch' };
  return null;
}

function outputSignature(output) {
  const { target, kind } = output;
  const imageSources = [...target.querySelectorAll('img')]
    .map((img) => img.getAttribute('src') || '')
    .join('|');
  const outputCount = target.querySelectorAll('canvas, img, .metarow, .batch-item.done, .bitem .bstatus.done').length;
  return `${kind}:${target.id}:${imageSources}:${outputCount}:${target.textContent.slice(0, 120)}`;
}

function createDock() {
  const dock = document.createElement('aside');
  dock.id = 'resultDock';
  dock.className = 'result-dock';
  dock.setAttribute('role', 'status');
  dock.setAttribute('aria-live', 'polite');
  dock.setAttribute('aria-label', t('result.a11y'));
  dock.innerHTML = `
    <div class="result-dock-main">
      <span class="result-dock-icon" aria-hidden="true"><span class="result-dock-check">✓</span><span class="result-dock-spinner"></span></span>
      <span class="result-dock-copy">
        <strong class="result-dock-title"></strong>
        <span class="result-dock-detail"></span>
      </span>
      <button class="result-dock-close" type="button" aria-label="${t('result.dismiss')}">×</button>
    </div>
    <div class="result-dock-actions">
      <button class="result-dock-btn result-dock-view" type="button">${t('result.view')}</button>
      <button class="result-dock-btn result-dock-download" type="button">${t('result.download')}</button>
    </div>
  `;
  document.body.appendChild(dock);

  $('.result-dock-close', dock).addEventListener('click', () => {
    state.dismissedSignature = state.lastSignature;
    dock.classList.remove('is-visible');
  });
  $('.result-dock-view', dock).addEventListener('click', () => {
    if (state.target) revealTarget(state.target, true);
  });
  $('.result-dock-download', dock).addEventListener('click', () => {
    const button = document.getElementById('downloadBtn');
    if (button && !button.classList.contains('hidden') && !button.disabled) button.click();
  });
  return dock;
}

function refreshLabels() {
  refreshWorkflowLabels();
  if (!state.dock) return;
  state.dock.setAttribute('aria-label', t('result.a11y'));
  $('.result-dock-title', state.dock).textContent = state.processing ? t('result.processing') : t('result.ready');
  $('.result-dock-view', state.dock).textContent = t('result.view');
  $('.result-dock-download', state.dock).textContent = t('result.download');
  $('.result-dock-close', state.dock).setAttribute('aria-label', t('result.dismiss'));
}

function setProcessing(on) {
  if (!state.dock) return;
  state.processing = on;
  updateWorkflow(on ? 2 : workflowStageWithoutOutput());
  state.dock.classList.toggle('is-processing', on);
  const title = $('.result-dock-title', state.dock);
  const detail = $('.result-dock-detail', state.dock);
  const view = $('.result-dock-view', state.dock);
  if (on) {
    title.textContent = t('result.processing');
    detail.textContent = t('result.processingDetail');
    syncJobProgress();
    view.disabled = true;
    state.dock.classList.add('is-visible');
    window.clearTimeout(state.pendingTimer);
    state.pendingTimer = window.setTimeout(() => {
      state.pendingAction = false;
      if (state.processing) {
        interruptCurrentJob(t('jobs.timeoutDetail'));
        setProcessing(false);
      }
    }, 90_000);
  } else {
    window.clearTimeout(state.pendingTimer);
    state.pendingAction = false;
    state.dock.classList.remove('is-processing');
    refreshLabels();
    if (!findOutput()) state.dock.classList.remove('is-visible');
  }
}

function revealTarget(target, intentional = false) {
  target.classList.remove('result-ready');
  // Restart the animation when a new output replaces an old one.
  void target.offsetWidth;
  target.classList.add('result-ready');
  if (!intentional) return;
  window.setTimeout(() => {
    try {
      target.scrollIntoView({
        behavior: globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
        block: 'center',
        inline: 'nearest',
      });
    } catch {
      target.scrollIntoView?.();
    }
  }, 120);
}

function showReady(output, signature, intentional) {
  const { target, kind } = output;
  state.target = target;
  updateWorkflow(3);
  state.processing = false;
  state.lastSignature = signature;
  window.clearTimeout(state.pendingTimer);

  const title = $('.result-dock-title', state.dock);
  const detail = $('.result-dock-detail', state.dock);
  const view = $('.result-dock-view', state.dock);
  const download = $('.result-dock-download', state.dock);
  const toolName = $('#toolName')?.textContent?.trim();
  const count = target.querySelectorAll('.batch-item.done, .bitem .bstatus.done, .bstatus.done').length;
  title.textContent = t('result.ready');
  detail.textContent = kind === 'batch'
    ? t('result.batchReadyDetail', { n: count || 1 })
    : toolName ? `${toolName} · ${t('result.readyDetail')}` : t('result.readyDetail');
  view.disabled = false;
  download.hidden = !isVisible(document.getElementById('downloadBtn'));
  state.dock.classList.remove('is-processing');
  if (state.dismissedSignature !== signature) state.dock.classList.add('is-visible');
  revealTarget(target, intentional);
  finishJob(output);

  void recordResult({
    signature,
    toolName: $('#toolName')?.textContent?.trim() || document.title.split(' — ')[0],
    page: currentPage(),
    kind,
    count,
    target,
  }).catch(() => {});
}

function scan() {
  state.scanTimer = null;
  const output = findOutput();
  syncJobProgress();
  if (!output) {
    if (state.target) state.target.classList.remove('result-ready');
    state.target = null;
    state.lastSignature = '';
    updateWorkflow(state.processing ? 2 : workflowStageWithoutOutput());
    if (!state.processing) state.dock?.classList.remove('is-visible');
    return;
  }

  const signature = outputSignature(output);
  const isNew = signature !== state.lastSignature;
  const intentional = state.pendingAction;
  if (isNew) {
    state.pendingAction = false;
    showReady(output, signature, intentional);
  } else if (state.dock) {
    // Keep the intent alive while an existing preview is being replaced. Several
    // tools hide the old result and reveal the new one in separate DOM turns.
    if (!state.processing) state.pendingAction = false;
    $('.result-dock-download', state.dock).hidden = !isVisible(document.getElementById('downloadBtn'));
    if (!state.processing && state.dismissedSignature !== signature) state.dock.classList.add('is-visible');
  }
}

function scheduleScan() {
  if (state.scanTimer !== null) return;
  state.scanTimer = window.setTimeout(scan, 0);
}

function isRunAction(button) {
  return button.id === 'runBtn' || button.id === 'batchRunBtn' || button.dataset.resultAction === 'run';
}

function init() {
  if (!document.body) return;
  createWorkflow();
  state.dock = createDock();
  document.addEventListener('toolsai:language', refreshLabels);
  const beginAction = (button, countOverride = 0) => {
    if (state.processing) return;
    beginJob(button, countOverride);
    state.pendingAction = true;
    setProcessing(true);
  };
  document.addEventListener('click', (event) => {
    const button = event.target?.closest?.('button');
    if (!button || !isRunAction(button)) return;
    beginAction(button);
  }, true);
  const trackAutomaticWork = (event) => {
    const input = event.target;
    // Metadata and the small set of declarative auto-process pages start work as
    // soon as a file is selected. Other tools still wait for Run/Apply.
    const autoProcessPage = document.body.dataset.autoProcess === 'true';
    const autoUpload = autoProcessPage && input?.files?.length === 1;
    const autoSetting = autoProcessPage && input?.id !== 'fileInput' && input?.closest?.('aside.side') && isVisible(document.getElementById('workspace'));
    if (input?.id === 'fileInput' && input.files?.length && (document.getElementById('infoGrid') || autoUpload)) {
      beginAction(null, input.files.length);
    } else if (autoSetting) {
      beginAction(null, 1);
    }
  };
  document.addEventListener('change', trackAutomaticWork, true);
  document.addEventListener('input', trackAutomaticWork, true);
  document.addEventListener('keydown', (event) => {
    const button = event.target?.closest?.('button');
    const shortcut = (event.ctrlKey || event.metaKey) && event.key === 'Enter';
    if ((button && isRunAction(button)) || shortcut) beginAction(button || document.getElementById('runBtn'));
  }, true);

  const beginAutoProcessIfNeeded = () => {
    if (document.body.dataset.autoProcess !== 'true' || state.processing || state.jobId) return;
    const workspace = document.getElementById('workspace');
    const view = document.getElementById('viewResult');
    if (isVisible(workspace) && view && !isVisible(view) && !findOutput()) beginAction(null, 1);
  };

  const observer = new MutationObserver((records) => {
    if (records.every((record) => state.dock.contains(record.target))) return;
    beginAutoProcessIfNeeded();
    // A failed run should not leave a permanent "working" state. Only react to
    // a newly-added error toast; an older error notification must not fail the
    // next job.
    const errorToast = records
      .flatMap((record) => [...record.addedNodes])
      .find((node) => node.nodeType === 1 && node.matches?.('#toasts .toast.err, #toasts .err'));
    if (errorToast && state.jobId) {
      failCurrentJob(errorToast.textContent);
      setProcessing(false);
    }
    scheduleScan();
  });
  observer.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['class', 'src', 'style', 'disabled'] });
  window.addEventListener('pagehide', () => {
    if (state.jobId && state.processing) interruptCurrentJob(t('jobs.interruptedDetail'));
    observer.disconnect();
  }, { once: true });
  scheduleScan();
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init, { once: true });
else init();
