/* Tools AI — shared tool-page boot + I/O helpers.
 *
 * Part of the P0 shell work (docs/PLAN-IMPROVE-MOST-USED-BN.md, item C1).
 * Every tool page used to copy-paste the same chrome + input wiring, and that
 * drift is exactly how the audit's page-boot bugs appeared (#37). This module
 * owns the repetitive parts so a fix lands in one place.
 *
 * Additive: no tool is forced to use it yet. Tools keep their own processing
 * logic and their own tool-specific strings; they only hand off the shared
 * chrome, image-input wiring, batch buttons and the boot skeleton.
 */
import { t } from './i18n.js';
import * as store from './store.js';
import { bootChrome, installErrorBoundary, showPageError } from './ui.js';

const $ = (sel, root = document) => root.querySelector(sel);

/** Fill the page header (tool name, description, document title) from the registry entry. */
export function fillHeader(tool) {
  if (!tool) return;
  const name = $('#toolName');
  if (name) name.textContent = tool.name || name.textContent;
  const desc = $('#toolDesc');
  if (desc) desc.textContent = tool.description || '';
  if (tool.name) document.title = `${tool.name} — ${t('nav.tools')}`;
}

/** Effective settings for a tool = schema defaults + stored overrides. */
export function buildSettings(tool) {
  return tool ? store.effectiveSettings(tool) : {};
}

/** Run the shared chrome boot, fetch the registry, find the tool and fill the header. */
export async function bootChromeAndRegistry(id) {
  bootChrome();
  installErrorBoundary();
  const registry = await store.getRegistry();
  const tool = registry.tools.find(x => x.id === id) || null;
  fillHeader(tool);
  return { registry, tool };
}

/**
 * Shared boot-failure handler: hides the skeleton and shows the page-level
 * error boundary (plan C6 / IMPROVEMENTS #61) instead of leaving a blank page.
 * Idempotent — safe to call from any tool's boot().catch().
 */
export function bootError(e) {
  console.error(e);
  clearSkeleton();
  showPageError('err.loadTool');
}

/**
 * Wire the file input, dropzone (click / drag-drop) and clipboard paste to a
 * single onFiles(FileList) entry point. Every lookup is optional so a missing
 * element can never break boot.
 */
export function wireImageInput({ inputId = 'fileInput', dropzoneId = 'dropzone', onFiles, onError } = {}) {
  const fail = onError || ((e) => console.error(e));
  const el = $(`#${inputId}`);
  if (el) {
    el.addEventListener('change', (e) => {
      if (el.files.length) void onFiles(Array.from(el.files)).catch(fail);
      e.target.value = '';
    });
  }
  const dz = $(`#${dropzoneId}`);
  if (dz) {
    dz.addEventListener('click', () => el?.click());
    dz.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); el?.click(); }
    });
    dz.addEventListener('dragover', (e) => { e.preventDefault(); dz.classList.add('drag'); });
    dz.addEventListener('dragleave', () => dz.classList.remove('drag'));
    dz.addEventListener('drop', (e) => {
      e.preventDefault();
      dz.classList.remove('drag');
      if (e.dataTransfer?.files?.length) void onFiles(e.dataTransfer.files).catch(fail);
    });
  }
  window.addEventListener('paste', (e) => {
    if (e.target?.closest?.('input, textarea, [contenteditable="true"]')) return;
    const files = Array.from(e.clipboardData?.items || [])
      .filter(item => item.type.startsWith('image/'))
      .map(item => item.getAsFile())
      .filter(Boolean);
    if (files.length) void onFiles(files).catch(fail);
  });
}

/** Wire the batch Run / Download-ZIP buttons to tool-provided handlers. */
export function wireBatchButtons({ runBtnId = 'batchRunBtn', zipBtnId = 'batchZipBtn', onRun, onZip } = {}) {
  const run = $(`#${runBtnId}`);
  if (run && onRun) run.addEventListener('click', onRun);
  const zip = $(`#${zipBtnId}`);
  if (zip && onZip) zip.addEventListener('click', onZip);
}

/** Insert a boot skeleton into <main> (removed by clearSkeleton once boot settles). */
export function mountSkeleton(id = 'pageSkeleton') {
  if ($('#' + id)) return;
  const main = $('#main') || document.body;
  const sk = document.createElement('div');
  sk.id = id;
  sk.className = 'skeleton-stack';
  sk.setAttribute('aria-hidden', 'true');
  sk.innerHTML = '<span class="skeleton skeleton-line"></span>'
    + '<span class="skeleton skeleton-line short"></span>'
    + '<span class="skeleton skeleton-control"></span>'
    + '<span class="skeleton skeleton-control"></span>';
  main.prepend(sk);
}

/** Remove the boot skeleton. Safe to call even if it was never mounted. */
export function clearSkeleton(id = 'pageSkeleton') {
  $('#' + id)?.remove();
}
