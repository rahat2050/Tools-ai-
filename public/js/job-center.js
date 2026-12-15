/* Tools AI — shared, browser-local Job Center.
 *
 * A job is only a privacy-safe status record. It never stores source files,
 * output blobs, image pixels, or server payloads. Tool pages use this module
 * through result-focus.js so progress and terminal state stay consistent.
 */
import { t } from './i18n.js';

const JOBS_KEY = 'toolsai.jobs.v1';
const MAX_JOBS = 20;
const STALE_AFTER = 30 * 60 * 1000;
const VALID_STATUSES = new Set(['running', 'done', 'error', 'interrupted']);

function timestamp() {
  return new Date().toISOString();
}

function readRaw() {
  try {
    const value = JSON.parse(localStorage.getItem(JOBS_KEY) || '[]');
    return Array.isArray(value) ? value.filter((job) => job && typeof job === 'object') : [];
  } catch {
    return [];
  }
}

function clampProgress(value) {
  const number = Number(value);
  return Number.isFinite(number) ? Math.max(0, Math.min(100, number)) : 0;
}

function normalize(job) {
  const status = VALID_STATUSES.has(job.status) ? job.status : 'error';
  const total = Math.max(1, Number(job.total ?? job.count) || 1);
  const completed = Math.max(0, Math.min(total, Number(job.completed) || 0));
  return {
    id: String(job.id || `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`),
    toolName: String(job.toolName || 'Tools AI').slice(0, 120),
    page: typeof job.page === 'string' && job.page.startsWith('/tools/') ? job.page : '/',
    kind: ['image', 'batch', 'metadata'].includes(job.kind) ? job.kind : 'image',
    count: total,
    total,
    completed,
    progress: clampProgress(job.progress ?? (status === 'done' ? 100 : completed / total * 100)),
    current: String(job.current || '').slice(0, 120),
    status,
    error: String(job.error || '').slice(0, 180),
    dismissed: job.dismissed === true,
    createdAt: job.createdAt || timestamp(),
    updatedAt: job.updatedAt || job.createdAt || timestamp(),
  };
}

function read() {
  return readRaw().map(normalize);
}

function emit() {
  try {
    const EventCtor = document.defaultView?.CustomEvent || globalThis.CustomEvent;
    if (EventCtor) document.dispatchEvent(new EventCtor('toolsai:jobs'));
  } catch {
    // localStorage and notification failures must never stop a tool run.
  }
}

function write(jobs, notify = true) {
  try {
    localStorage.setItem(JOBS_KEY, JSON.stringify(jobs.map(normalize).slice(0, MAX_JOBS)));
    if (notify) emit();
  } catch {
    // Job Center is an enhancement; private image processing must keep working
    // when storage is disabled or full.
  }
}

function staleJobs(jobs) {
  const now = Date.now();
  let changed = false;
  const next = jobs.map((job) => {
    const updated = Date.parse(job.updatedAt || job.createdAt);
    if (job.status === 'running' && Number.isFinite(updated) && now - updated > STALE_AFTER) {
      changed = true;
      return normalize({
        ...job,
        status: 'interrupted',
        progress: Math.min(job.progress, 99),
        error: t('jobs.interruptedDetail'),
        updatedAt: timestamp(),
      });
    }
    return job;
  });
  if (changed) write(next, false);
  return next;
}

export function getJobs() {
  return staleJobs(read());
}

export function startJob({ toolName, page, kind = 'image', count = 1 } = {}) {
  const total = Math.max(1, Number(count) || 1);
  const job = normalize({
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    toolName,
    page,
    kind,
    count: total,
    total,
    completed: 0,
    progress: 0,
    current: '',
    status: 'running',
    error: '',
    dismissed: false,
    createdAt: timestamp(),
    updatedAt: timestamp(),
  });
  write([job, ...read()]);
  return job.id;
}

export function updateJob(id, patch = {}) {
  if (!id) return;
  const jobs = read();
  const index = jobs.findIndex((job) => job.id === id);
  if (index < 0) return;
  const current = jobs[index];
  const next = normalize({ ...current, ...patch, id: current.id, updatedAt: timestamp() });
  const unchanged = ['status', 'progress', 'completed', 'total', 'current', 'error', 'dismissed', 'count']
    .every((key) => next[key] === current[key]);
  if (unchanged) return;
  jobs[index] = next;
  write(jobs);
}

export function updateJobProgress(id, { progress, completed, total, current } = {}) {
  const jobs = read();
  const job = jobs.find((item) => item.id === id);
  if (!job || job.status !== 'running') return;
  const nextTotal = Math.max(1, Number(total ?? job.total) || 1);
  const nextCompleted = Math.max(0, Math.min(nextTotal, Number(completed ?? job.completed) || 0));
  const nextProgress = progress == null
    ? (nextCompleted / nextTotal) * 100
    : clampProgress(progress);
  updateJob(id, {
    total: nextTotal,
    count: nextTotal,
    completed: nextCompleted,
    progress: nextProgress,
    current: current == null ? job.current : current,
  });
}

export function completeJob(id, patch = {}) {
  updateJob(id, {
    ...patch,
    status: 'done',
    progress: 100,
    completed: patch.completed ?? patch.total ?? 1,
    current: '',
    error: '',
  });
}

export function failJob(id, error, patch = {}) {
  updateJob(id, {
    ...patch,
    status: 'error',
    error: String(error || t('jobs.errorDetail')).slice(0, 180),
    current: '',
  });
}

export function interruptJob(id, error) {
  updateJob(id, {
    status: 'interrupted',
    error: String(error || t('jobs.interruptedDetail')).slice(0, 180),
    current: '',
  });
}

export function dismissJob(id) {
  updateJob(id, { dismissed: true });
}

export function reopenJob(id) {
  updateJob(id, { dismissed: false });
}

export function clearJobs() {
  try { localStorage.removeItem(JOBS_KEY); } catch {}
  emit();
}

export function removeJob(id) {
  write(read().filter((job) => job.id !== id));
}

function relativeTime(iso) {
  const value = Date.parse(iso);
  if (!Number.isFinite(value)) return '';
  const seconds = Math.round((value - Date.now()) / 1000);
  const absolute = Math.abs(seconds);
  const [amount, unit] = absolute < 60 ? [seconds, 'second']
    : absolute < 3600 ? [Math.round(seconds / 60), 'minute']
      : absolute < 86400 ? [Math.round(seconds / 3600), 'hour']
        : [Math.round(seconds / 86400), 'day'];
  try {
    return new Intl.RelativeTimeFormat(document.documentElement.lang === 'bn' ? 'bn' : 'en', { numeric: 'auto' }).format(amount, unit);
  } catch {
    return new Date(value).toLocaleString();
  }
}

function kindLabel(job) {
  if (job.kind === 'batch') return t('jobs.batch', { n: job.total || 1 });
  if (job.kind === 'metadata') return t('jobs.metadata');
  return t('jobs.image');
}

function statusLabel(job) {
  const key = job.status === 'running' ? 'jobs.running'
    : job.status === 'done' ? 'jobs.done'
      : job.status === 'error' ? 'jobs.error' : 'jobs.interrupted';
  return t(key);
}

function init() {
  if (!document.body || document.getElementById('jobsBtn')) return;
  const nav = document.querySelector('header.site nav');
  if (!nav) return;

  const button = document.createElement('button');
  button.id = 'jobsBtn';
  button.className = 'iconbtn jobs-btn';
  button.type = 'button';
  button.setAttribute('aria-expanded', 'false');
  button.setAttribute('aria-controls', 'jobsPanel');
  button.setAttribute('aria-label', t('jobs.title'));
  button.innerHTML = '<span class="jobs-btn-label"></span><span class="jobs-count hidden">0</span>';
  nav.insertBefore(button, nav.querySelector('#settingsBtn') || null);

  const panel = document.createElement('aside');
  panel.id = 'jobsPanel';
  panel.className = 'job-panel hidden';
  panel.setAttribute('aria-labelledby', 'jobsPanelTitle');
  panel.innerHTML = `
    <div class="job-panel-head">
      <div><h2 id="jobsPanelTitle"></h2><p class="job-panel-sub"></p></div>
      <button type="button" class="job-panel-close" aria-label="×">×</button>
    </div>
    <div class="job-list"></div>
    <div class="job-panel-foot"><button type="button" class="iconbtn danger job-clear"></button></div>
  `;
  document.body.appendChild(panel);

  const render = () => renderPanel(button, panel);
  document.addEventListener('toolsai:jobs', render);
  document.addEventListener('toolsai:language', render);
  window.addEventListener('storage', (event) => {
    if (event.key === JOBS_KEY) render();
  });
  render();

  const close = () => {
    panel.classList.add('hidden');
    button.setAttribute('aria-expanded', 'false');
  };
  button.addEventListener('click', () => {
    const open = panel.classList.toggle('hidden') === false;
    button.setAttribute('aria-expanded', String(open));
    if (open) panel.querySelector('.job-panel-close')?.focus();
  });
  panel.querySelector('.job-panel-close').addEventListener('click', close);
  panel.querySelector('.job-clear').addEventListener('click', clearJobs);
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !panel.classList.contains('hidden')) {
      event.preventDefault();
      close();
      button.focus();
    }
  });
  document.addEventListener('click', (event) => {
    if (!panel.classList.contains('hidden') && !panel.contains(event.target) && !button.contains(event.target)) close();
  });
}

function renderPanel(button, panel) {
  if (!button || !panel) return;
  const jobs = getJobs();
  const list = panel.querySelector('.job-list');
  const active = jobs.filter((job) => job.status === 'running' && !job.dismissed).length;
  button.querySelector('.jobs-btn-label').textContent = t('jobs.button');
  const count = button.querySelector('.jobs-count');
  count.textContent = String(active);
  count.classList.toggle('hidden', active === 0);
  button.setAttribute('aria-label', t('jobs.title'));
  panel.querySelector('#jobsPanelTitle').textContent = t('jobs.title');
  panel.querySelector('.job-panel-close').setAttribute('aria-label', t('jobs.close'));
  panel.querySelector('.job-panel-sub').textContent = t('jobs.sub');
  panel.querySelector('.job-clear').textContent = t('jobs.clear');
  list.innerHTML = '';

  if (!jobs.length) {
    const empty = document.createElement('div');
    empty.className = 'job-empty';
    empty.textContent = t('jobs.empty');
    list.appendChild(empty);
    return;
  }

  for (const job of jobs) {
    const item = document.createElement('article');
    item.className = `job-card ${job.status}${job.dismissed ? ' is-dismissed' : ''}`;
    item.setAttribute('data-job-id', job.id);

    const icon = document.createElement('span');
    icon.className = 'job-status-icon';
    icon.setAttribute('aria-hidden', 'true');
    icon.textContent = job.status === 'done' ? '✓' : job.status === 'running' ? '◌' : job.status === 'error' ? '!' : '–';
    item.appendChild(icon);

    const copy = document.createElement('div');
    copy.className = 'job-copy';
    const name = document.createElement('strong');
    name.textContent = job.toolName || t('history.unknown');
    copy.appendChild(name);

    const meta = document.createElement('span');
    const age = relativeTime(job.updatedAt || job.createdAt);
    const progress = job.status === 'running' ? ` · ${Math.round(job.progress)}%` : '';
    const dismissed = job.dismissed ? ` · ${t('jobs.dismissed')}` : '';
    meta.textContent = `${kindLabel(job)} · ${statusLabel(job)}${progress}${dismissed}${age ? ` · ${age}` : ''}`;
    copy.appendChild(meta);

    if (job.status === 'running') {
      const progressWrap = document.createElement('div');
      progressWrap.className = 'job-progress';
      progressWrap.setAttribute('role', 'progressbar');
      progressWrap.setAttribute('aria-valuemin', '0');
      progressWrap.setAttribute('aria-valuemax', '100');
      progressWrap.setAttribute('aria-valuenow', String(Math.round(job.progress)));
      progressWrap.setAttribute('aria-label', t('a11y.progress', { pct: Math.round(job.progress) }));
      const progressBar = document.createElement('span');
      progressBar.style.width = `${job.progress}%`;
      progressWrap.appendChild(progressBar);
      copy.appendChild(progressWrap);
      if (job.current) {
        const current = document.createElement('small');
        current.textContent = job.current;
        copy.appendChild(current);
      }
    }
    if (job.error) {
      const error = document.createElement('small');
      error.className = 'job-error';
      error.textContent = job.error;
      copy.appendChild(error);
    }
    item.appendChild(copy);

    const actions = document.createElement('div');
    actions.className = 'job-actions';
    if (typeof job.page === 'string' && job.page.startsWith('/tools/')) {
      const open = document.createElement('a');
      open.className = 'iconbtn';
      open.href = job.page;
      open.textContent = t('jobs.open');
      actions.appendChild(open);
    }
    const visibility = document.createElement('button');
    visibility.className = 'iconbtn job-visibility';
    visibility.type = 'button';
    visibility.textContent = job.dismissed ? t('jobs.reopen') : t('jobs.dismiss');
    visibility.addEventListener('click', () => job.dismissed ? reopenJob(job.id) : dismissJob(job.id));
    actions.appendChild(visibility);

    const remove = document.createElement('button');
    remove.className = 'iconbtn job-remove';
    remove.type = 'button';
    remove.textContent = '×';
    remove.setAttribute('aria-label', t('jobs.remove'));
    remove.addEventListener('click', () => removeJob(job.id));
    actions.appendChild(remove);
    item.appendChild(actions);
    list.appendChild(item);
  }
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init, { once: true });
else init();
