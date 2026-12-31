/* Shared, decorative 2D rocket launch driven by a tool's real progress bar.
   The progressbar remains the accessible source of truth; the rocket is hidden
   from assistive technology and is only shown while work is actually underway. */

const states = new WeakMap();
const START_DELAY_MS = 160;
const COMPLETE_HOLD_MS = 1000;

function resolveProgress(progress) {
  if (progress) return progress;
  return typeof document !== 'undefined' ? document.getElementById('progress') : null;
}

function clamp(value) {
  const number = Number(value);
  return Number.isFinite(number) ? Math.max(0, Math.min(100, number)) : 0;
}

function clearTimer(state, key) {
  if (state[key]) {
    clearTimeout(state[key]);
    state[key] = null;
  }
}

function hide(state) {
  clearTimer(state, 'startTimer');
  clearTimer(state, 'hideTimer');
  state.active = false;
  state.complete = false;
  state.panel.classList.add('hidden');
  state.panel.dataset.state = 'idle';
}

function show(state, value, complete = false) {
  clearTimer(state, 'startTimer');
  clearTimer(state, 'hideTimer');
  state.active = true;
  state.complete = complete;
  state.suppressZero = false;
  state.panel.classList.remove('hidden');
  state.panel.dataset.state = complete ? 'complete' : 'running';
  state.panel.style.setProperty('--rocket-progress', `${clamp(value)}%`);
  if (complete) state.hideTimer = setTimeout(() => hide(state), COMPLETE_HOLD_MS);
}

function scheduleStart(state) {
  clearTimer(state, 'startTimer');
  state.startTimer = setTimeout(() => {
    state.startTimer = null;
    if (state.suppressZero || state.active || state.complete) return;
    if (Number(state.progress.getAttribute('aria-valuenow')) === 0) show(state, 0);
  }, START_DELAY_MS);
}

function update(state, value) {
  const pct = clamp(value);
  clearTimer(state, 'hideTimer');
  if (pct <= 0) {
    clearTimer(state, 'startTimer');
    if (state.suppressZero) return;
    if (state.active && !state.complete) {
      show(state, 0);
      return;
    }
    if (state.complete) {
      state.active = false;
      state.complete = false;
      state.panel.classList.add('hidden');
      state.panel.dataset.state = 'idle';
    }
    scheduleStart(state);
    return;
  }

  state.suppressZero = false;
  clearTimer(state, 'startTimer');
  if (pct >= 100) {
    // Do not launch for a fast 0 -> 100 operation that never showed activity.
    if (!state.active && !state.complete) {
      hide(state);
      return;
    }
    show(state, 100, true);
    return;
  }
  show(state, pct);
}

/** Mount one rocket beside #progress. Safe to call repeatedly. */
export function mountRocketProgress(progress) {
  const element = resolveProgress(progress);
  if (!element) return null;
  const existing = states.get(element);
  if (existing) return existing.panel;

  const panel = element.ownerDocument.createElement('div');
  panel.className = 'rocket-launch hidden';
  panel.dataset.rocketLaunch = '';
  panel.dataset.state = 'idle';
  panel.setAttribute('aria-hidden', 'true');
  panel.innerHTML = `
    <span class="rocket-launch__trail"></span>
    <span class="rocket-launch__track">
      <svg class="rocket-launch__rocket" viewBox="0 0 48 64" aria-hidden="true" focusable="false">
        <path class="rocket-launch__flame" d="M18 43 Q24 63 30 43 Q24 51 18 43Z"></path>
        <path class="rocket-launch__fin" d="M15 34 L7 47 L16 44Z"></path>
        <path class="rocket-launch__fin" d="M33 34 L41 47 L32 44Z"></path>
        <path class="rocket-launch__body" d="M24 3 C14 12 12 25 14 43 H34 C36 25 34 12 24 3Z"></path>
        <path class="rocket-launch__nose" d="M24 3 C20 8 18 13 17 18 H31 C30 13 28 8 24 3Z"></path>
        <circle class="rocket-launch__window" cx="24" cy="27" r="5"></circle>
      </svg>
    </span>`;
  element.insertAdjacentElement('afterend', panel);

  const state = {
    progress: element,
    panel,
    active: false,
    complete: false,
    suppressZero: false,
    startTimer: null,
    hideTimer: null,
    observer: null,
  };
  states.set(element, state);

  const Observer = element.ownerDocument.defaultView?.MutationObserver;
  if (Observer) {
    state.observer = new Observer(() => {
      const value = Number(element.getAttribute('aria-valuenow'));
      if (Number.isFinite(value)) update(state, value);
    });
    state.observer.observe(element, { attributes: true, attributeFilter: ['aria-valuenow'] });
  }

  const initial = Number(element.getAttribute('aria-valuenow'));
  if (Number.isFinite(initial) && initial > 0) update(state, initial);
  return panel;
}

function stateFor(progress) {
  const element = resolveProgress(progress);
  if (!element) return null;
  mountRocketProgress(element);
  return states.get(element) || null;
}

/** Start immediately, including while the first file is still being decoded. */
export function startRocketProgress(progress) {
  const state = stateFor(progress);
  if (state) show(state, 0);
}

/** Update the rocket from the same percentage used by the progressbar. */
export function setRocketProgress(pct, progress) {
  const state = stateFor(progress);
  if (state && Number.isFinite(Number(pct))) update(state, Number(pct));
}

/** Hold the rocket at the top briefly after the real result is ready. */
export function finishRocketProgress(progress) {
  const state = stateFor(progress);
  if (state) show(state, 100, true);
}

/** Hide and cancel pending launch/completion timers on reset or failure. */
export function cancelRocketProgress(progress) {
  const element = resolveProgress(progress);
  const state = element ? states.get(element) : null;
  if (!state) return;
  state.suppressZero = true;
  hide(state);
}

// Module scripts run after parsing in the app. The explicit mount calls in tool
// boot code also cover jsdom's reused module registry across page fixtures.
if (typeof document !== 'undefined') {
  const mount = () => mountRocketProgress();
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount, { once: true });
  else mount();
}
