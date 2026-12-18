/* Undo/redo for schema-driven, single-image editors. Stores settings only; source pixels stay put. */
import * as store from './store.js';

export function createSettingsHistory({ state, toolId, render, scheduleRender, limit = 60 }) {
  let entries = [];
  let index = -1;
  let pendingRecord;
  const undoButton = document.querySelector('#undoBtn');
  const redoButton = document.querySelector('#redoBtn');
  const clone = value => JSON.parse(JSON.stringify(value));
  const canUse = () => Boolean(state.bitmap && state.settings && !state.batchMode);

  function refresh() {
    if (undoButton) undoButton.disabled = !canUse() || state.busy || index <= 0;
    if (redoButton) redoButton.disabled = !canUse() || state.busy || index < 0 || index >= entries.length - 1;
  }
  function record() {
    if (!state.settings) return;
    const next = clone(state.settings);
    if (index >= 0 && JSON.stringify(entries[index]) === JSON.stringify(next)) { refresh(); return; }
    entries = entries.slice(0, index + 1);
    entries.push(next);
    if (entries.length > limit) entries.shift();
    index = entries.length - 1;
    refresh();
  }
  function reset() {
    clearTimeout(pendingRecord);
    entries = [];
    index = -1;
    record();
  }
  function restore(nextIndex) {
    if (!canUse() || state.busy || nextIndex < 0 || nextIndex >= entries.length || nextIndex === index) return;
    index = nextIndex;
    const snapshot = entries[index];
    for (const key of Object.keys(state.settings)) delete state.settings[key];
    Object.assign(state.settings, clone(snapshot));
    const schema = state.tool?.settings || [];
    for (const setting of schema) {
      const value = state.settings[setting.key];
      state.controls?.setValue(setting.key, value);
      store.setToolSetting(toolId, setting.key, value);
    }
    refresh();
    scheduleRender ? scheduleRender(render) : render();
  }
  function flushPendingRecord() {
    if (pendingRecord) { clearTimeout(pendingRecord); pendingRecord = null; record(); }
  }
  function undo() { flushPendingRecord(); restore(index - 1); }
  function redo() { flushPendingRecord(); restore(index + 1); }

  document.querySelector('#sideControls')?.addEventListener('input', () => {
    clearTimeout(pendingRecord);
    pendingRecord = setTimeout(record, 220);
  });
  document.querySelector('#sideControls')?.addEventListener('change', () => {
    clearTimeout(pendingRecord);
    pendingRecord = setTimeout(record, 0);
  });
  undoButton?.addEventListener('click', undo);
  redoButton?.addEventListener('click', redo);
  window.addEventListener('keydown', event => {
    if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
    if (event.target.matches?.('input[type="text"], textarea, [contenteditable="true"]')) return;
    if (event.key.toLowerCase() === 'z') { event.preventDefault(); event.shiftKey ? redo() : undo(); }
    else if (event.key.toLowerCase() === 'y') { event.preventDefault(); redo(); }
  });
  refresh();
  return { record, reset, undo, redo, refresh };
}
