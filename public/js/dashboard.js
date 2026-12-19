/* Tools AI — dashboard: tool registry cards, per-tool enable + settings, global settings */
import { t, pick, setLang, getLang } from './i18n.js';
import * as store from './store.js';
import { renderControls } from './controls.js';
import { getHistory, clearHistory, removeHistory } from './history.js';
import { sweepI18n } from './ui.js';

const $ = (sel, root = document) => root.querySelector(sel);

/* ---------------------------------------------------------- favorites */
function getFavorites() {
  try { return JSON.parse(localStorage.getItem('tools-ai-favorites') || '[]'); }
  catch { return []; }
}
function setFavorites(favs) {
  try { localStorage.setItem('tools-ai-favorites', JSON.stringify(favs)); }
  catch {}
}
function isFavorite(toolId) {
  return getFavorites().includes(toolId);
}
function toggleFavorite(toolId) {
  const favs = getFavorites();
  const idx = favs.indexOf(toolId);
  if (idx >= 0) favs.splice(idx, 1);
  else favs.push(toolId);
  setFavorites(favs);
}

/* ---------------------------------------------------------- recent work */
function relativeTime(iso) {
  const timestamp = Date.parse(iso);
  if (!Number.isFinite(timestamp)) return '';
  const seconds = Math.round((timestamp - Date.now()) / 1000);
  const absolute = Math.abs(seconds);
  const [value, unit] = absolute < 60 ? [seconds, 'second']
    : absolute < 3600 ? [Math.round(seconds / 60), 'minute']
      : absolute < 86400 ? [Math.round(seconds / 3600), 'hour']
        : [Math.round(seconds / 86400), 'day'];
  try {
    return new Intl.RelativeTimeFormat(getLang() === 'bn' ? 'bn' : 'en', { numeric: 'auto' }).format(value, unit);
  } catch {
    return new Date(timestamp).toLocaleString();
  }
}

function historyKindLabel(item) {
  if (item.kind === 'batch') return t('history.batch', { n: item.count || 1 });
  if (item.kind === 'metadata') return t('history.metadata');
  return t('history.image');
}

function renderRecentHistory() {
  const panel = $('#recentPanel');
  const grid = $('#recentGrid');
  if (!panel || !grid) return;
  const items = getHistory();
  $('#recentTitle').textContent = t('history.title');
  $('#recentSub').textContent = t('history.sub');
  $('#clearHistoryBtn').textContent = t('history.clear');
  panel.classList.toggle('hidden', items.length === 0);
  grid.innerHTML = '';
  for (const item of items) {
    const card = document.createElement('article');
    card.className = 'recent-card';

    const visual = document.createElement('div');
    visual.className = 'recent-thumb' + (item.thumbnail ? '' : ' recent-thumb-empty');
    if (item.thumbnail) {
      const image = document.createElement('img');
      image.src = item.thumbnail;
      image.alt = item.toolName || t('history.unknown');
      visual.appendChild(image);
    } else {
      visual.textContent = item.kind === 'metadata' ? '🏷️' : item.kind === 'batch' ? '🗂️' : '✨';
      visual.setAttribute('aria-hidden', 'true');
    }
    card.appendChild(visual);

    const body = document.createElement('div');
    body.className = 'recent-body';
    const name = document.createElement('strong');
    name.className = 'recent-name';
    name.textContent = item.toolName || t('history.unknown');
    body.appendChild(name);
    const meta = document.createElement('div');
    meta.className = 'recent-meta';
    const age = relativeTime(item.createdAt);
    meta.textContent = age ? `${historyKindLabel(item)} · ${age}` : historyKindLabel(item);
    body.appendChild(meta);
    card.appendChild(body);

    const actions = document.createElement('div');
    actions.className = 'recent-actions';
    const open = document.createElement('a');
    open.className = 'iconbtn primary';
    open.href = typeof item.page === 'string' && item.page.startsWith('/tools/') ? item.page : '/';
    open.textContent = t('history.open');
    actions.appendChild(open);
    const remove = document.createElement('button');
    remove.className = 'iconbtn recent-remove';
    remove.type = 'button';
    remove.textContent = '×';
    remove.setAttribute('aria-label', `${t('history.remove')}: ${item.toolName || t('history.unknown')}`);
    remove.addEventListener('click', () => removeHistory(item.id));
    actions.appendChild(remove);
    card.appendChild(actions);
    grid.appendChild(card);
  }
}

function applyTheme(theme) {
  document.documentElement.dataset.theme = theme;
}

function toast(msg, kind) {
  const box = $('#toasts');
  const el = document.createElement('div');
  el.className = 'toast' + (kind ? ' ' + kind : '');
  el.textContent = msg;
  box.appendChild(el);
  setTimeout(() => el.remove(), 3200);
}

/* ---------------------------------------------------------- search state */
let searchFilter = '';
let showFavorites = false;
let categoryFilter = 'all';
const TOOL_GROUPS = {
  ai: new Set(['remove-bg', 'id-photo', 'upscale', 'face-blur']),
  edit: new Set(['grayscale', 'rotate', 'resize', 'crop', 'adjust', 'filter', 'text-overlay', 'border']),
  files: new Set(['compress', 'convert']),
  inspect: new Set(['metadata']),
};

/* ---------------------------------------------------------- tool cards */
function renderTools(registry) {
  const grid = $('#toolGrid');
  grid.innerHTML = '';

  const favs = getFavorites();
  const searchLower = searchFilter.toLowerCase();

  const filtered = registry.tools.filter((tool) => {
    if (showFavorites && !favs.includes(tool.id)) return false;
    if (categoryFilter !== 'all' && !TOOL_GROUPS[categoryFilter]?.has(tool.id)) return false;
    if (searchLower) {
      const haystack = ((tool.name || '') + ' ' + (tool.description || '') + ' ' + (tool.tags || []).join(' ')).toLowerCase();
      if (!haystack.includes(searchLower)) return false;
    }
    return true;
  });

  if (filtered.length === 0 && (searchLower || showFavorites || categoryFilter !== 'all')) {
    const empty = document.createElement('div');
    empty.className = 'empty';
    empty.style.gridColumn = '1 / -1';
    empty.style.textAlign = 'center';
    empty.style.padding = '3rem';
    empty.style.color = 'var(--muted)';
    empty.textContent = showFavorites ? t('dash.noFavs') : t('dash.noResults');
    grid.appendChild(empty);
    return;
  }

  for (const tool of filtered) {
    const enabled = store.isToolEnabled(tool.id);
    const planned = tool.status !== 'available';
    const card = document.createElement('article');
    card.className = 'card' + (enabled && !planned ? '' : ' disabled');

    const top = document.createElement('div');
    top.className = 'top';
    const icon = document.createElement('div');
    icon.className = 'icon';
    icon.textContent = tool.icon || '🧰';
    const head = document.createElement('div');
    head.style.flex = '1';
    const h3 = document.createElement('h2');
    h3.textContent = pick(tool, 'name');
    const badge = document.createElement('span');
    badge.className = 'badge ' + (planned ? 'soon' : enabled ? 'live' : '');
    badge.textContent = planned ? t('tools.soon') : enabled ? 'live' : t('tools.disabled');
    head.appendChild(h3);
    head.appendChild(document.createElement('br'));
    head.appendChild(badge);
    top.appendChild(icon);
    top.appendChild(head);

    const fav = document.createElement('button');
    fav.className = 'iconbtn favbtn' + (favs.includes(tool.id) ? ' filled' : '');
    fav.textContent = '☆';
    fav.setAttribute('aria-label', 'Favorite ' + pick(tool, 'name'));
    fav.addEventListener('click', (e) => {
      e.stopPropagation();
      toggleFavorite(tool.id);
      renderTools(registry);
    });
    top.appendChild(fav);

    card.appendChild(top);

    const desc = document.createElement('div');
    desc.className = 'desc';
    desc.textContent = pick(tool, 'description');
    card.appendChild(desc);

    if (tool.tags) {
      const tags = document.createElement('div');
      tags.className = 'tags';
      for (const tag of tool.tags) {
        const el = document.createElement('span');
        el.className = 'tag';
        el.textContent = tag;
        tags.appendChild(el);
      }
      card.appendChild(tags);
    }

    const actions = document.createElement('div');
    actions.className = 'actions';

    if (!planned) {
      const open = document.createElement('a');
      open.className = 'iconbtn primary';
      open.href = enabled ? tool.page : '#';
      open.textContent = t('tools.open');
      open.addEventListener('click', (e) => {
        if (!enabled) e.preventDefault();
      });
      actions.appendChild(open);

      const cfg = document.createElement('button');
      cfg.className = 'iconbtn';
      cfg.textContent = '⚙ ' + t('tools.settings');
      cfg.addEventListener('click', () => openToolDrawer(tool, registry));
      actions.appendChild(cfg);

      const sw = document.createElement('label');
      sw.className = 'switch';
      sw.title = t('tools.enable');
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.checked = enabled;
      const track = document.createElement('span');
      track.className = 'track';
      cb.addEventListener('change', () => {
        store.setToolEnabled(tool.id, cb.checked);
        renderTools(registry);
      });
      sw.appendChild(cb);
      sw.appendChild(track);
      actions.appendChild(sw);
      actions.appendChild(Object.assign(document.createElement('span'), { className: 'spacer' }));
      const state = document.createElement('span');
      state.style.fontSize = '12px';
      state.style.color = 'var(--muted)';
      state.textContent = t('tools.enable');
      actions.appendChild(state);
    } else {
      const soon = document.createElement('span');
      soon.className = 'badge soon';
      soon.textContent = t('tools.soon');
      actions.appendChild(soon);
    }
    card.appendChild(actions);
    grid.appendChild(card);
  }
}

/* ---------------------------------------------------------- tool settings drawer */
let drawerController = null;

function openDrawer(titleText, subText, bodyBuilder) {
  closeDrawer();
  const previousFocus = document.activeElement;
  const backdrop = document.createElement('div');
  backdrop.className = 'drawer-backdrop open';
  const drawer = document.createElement('div');
  drawer.className = 'drawer';
  drawer.setAttribute('role', 'dialog');
  drawer.setAttribute('aria-modal', 'true');
  drawer.setAttribute('aria-labelledby', 'drawer-title');
  drawer.tabIndex = -1;
  const h2 = document.createElement('h2');
  h2.id = 'drawer-title';
  h2.textContent = titleText;
  const sub = document.createElement('div');
  sub.className = 'sub';
  sub.textContent = subText;
  drawer.appendChild(h2);
  drawer.appendChild(sub);
  const body = document.createElement('div');
  drawer.appendChild(body);
  const foot = document.createElement('div');
  foot.className = 'foot';
  drawer.appendChild(foot);
  backdrop.appendChild(drawer);
  document.body.appendChild(backdrop);
  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop) closeDrawer();
  });
  const onKey = (e) => {
    if (e.key === 'Escape') { e.preventDefault(); closeDrawer(); return; }
    if (e.key !== 'Tab') return;
    const focusable = Array.from(drawer.querySelectorAll('a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])')).filter(el => el.getClientRects().length);
    if (!focusable.length) { e.preventDefault(); drawer.focus(); return; }
    const first = focusable[0], last = focusable[focusable.length - 1];
    if (e.shiftKey && (document.activeElement === first || !drawer.contains(document.activeElement))) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && (document.activeElement === last || !drawer.contains(document.activeElement))) { e.preventDefault(); first.focus(); }
  };
  document.addEventListener('keydown', onKey);
  drawerController = { backdrop, onKey, previousFocus };
  bodyBuilder(body, foot);
  const first = drawer.querySelector('button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), a[href]');
  (first || drawer).focus();
  return { body, foot };
}
function closeDrawer() {
  if (!drawerController) return;
  document.removeEventListener('keydown', drawerController.onKey);
  const previousFocus = drawerController.previousFocus;
  drawerController.backdrop.remove();
  drawerController = null;
  if (previousFocus?.isConnected) previousFocus.focus();
}

function openToolDrawer(tool, registry) {
  const values = store.effectiveSettings(tool);
  openDrawer(pick(tool, 'name') + ' — ' + t('tools.settings'), t('settings.applyNote'), (body, foot) => {
    const ctrl = renderControls(body, tool.settings || [], values, {
      onChange: (key, value) => store.setToolSetting(tool.id, key, value),
    });

    const presetsWrap = document.createElement('div');
    presetsWrap.className = 'ctl group-title';
    presetsWrap.textContent = t('rb.presets');
    body.appendChild(presetsWrap);
    const presetRow = document.createElement('div');
    presetRow.className = 'ctl-row';
    presetRow.style.flexWrap = 'wrap';
    for (const p of tool.presets || []) {
      const b = document.createElement('button');
      b.className = 'iconbtn';
      b.textContent = pick(p, 'label');
      b.addEventListener('click', () => {
        store.setToolSettings(tool.id, p.values);
        const merged = store.effectiveSettings(tool);
        for (const [k, v] of Object.entries(merged)) ctrl.setValue(k, v);
      });
      presetRow.appendChild(b);
    }
    body.appendChild(presetRow);

    const reset = document.createElement('button');
    reset.className = 'iconbtn danger';
    reset.textContent = t('settings.resetTool');
    reset.addEventListener('click', () => {
      store.resetTool(tool.id);
      const merged = store.effectiveSettings(tool);
      for (const [k, v] of Object.entries(merged)) ctrl.setValue(k, v);
      toast(t('global.resetDone'), 'ok');
    });
    foot.appendChild(reset);
    const close = document.createElement('button');
    close.className = 'iconbtn primary';
    close.textContent = t('settings.close');
    close.addEventListener('click', closeDrawer);
    foot.appendChild(close);
  });
}

/* ---------------------------------------------------------- global settings drawer */
function openGlobalDrawer(registry) {
  openDrawer(t('global.title'), t('global.sub'), (body, foot) => {
    const mkRow = (labelKey, control) => {
      const row = document.createElement('div');
      row.className = 'ctl';
      const lbl = document.createElement('label');
      lbl.className = 'lbl';
      control.id = `global-control-${labelKey.replace(/[^a-z0-9]/gi, '-')}`;
      lbl.htmlFor = control.id;
      const nm = document.createElement('span');
      nm.textContent = t(labelKey);
      lbl.appendChild(nm);
      row.appendChild(lbl);
      row.appendChild(control);
      body.appendChild(row);
      return row;
    };

    // language
    const langSel = document.createElement('select');
    for (const [v, l] of [['en', 'English'], ['bn', 'বাংলা']]) {
      const op = document.createElement('option');
      op.value = v;
      op.textContent = l;
      langSel.appendChild(op);
    }
    langSel.value = getLang();
    langSel.addEventListener('change', () => {
      store.setGlobal('lang', langSel.value);
      location.reload();
    });
    mkRow('global.language', langSel);

    // theme
    const themeSel = document.createElement('select');
    for (const [v, k] of [['light', 'global.theme.light'], ['dark', 'global.theme.dark']]) {
      const op = document.createElement('option');
      op.value = v;
      op.textContent = t(k);
      themeSel.appendChild(op);
    }
    themeSel.value = store.getGlobal('theme');
    themeSel.addEventListener('change', () => {
      store.setGlobal('theme', themeSel.value);
      applyTheme(themeSel.value);
    });
    mkRow('global.theme', themeSel);

    // model cache
    const cacheRow = document.createElement('div');
    cacheRow.className = 'ctl-row';
    const sw = document.createElement('label');
    sw.className = 'switch';
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.checked = store.getGlobal('cacheModel') !== false;
    const track = document.createElement('span');
    track.className = 'track';
    cb.addEventListener('change', () => store.setGlobal('cacheModel', cb.checked));
    sw.appendChild(cb);
    sw.appendChild(track);
    const cacheTxt = document.createElement('span');
    cacheTxt.style.fontSize = '13px';
    cacheTxt.textContent = t('global.cache');
    cb.setAttribute('aria-label', t('global.cache'));
    cacheRow.appendChild(sw);
    cacheRow.appendChild(cacheTxt);
    body.appendChild(cacheRow);
    const cacheHint = document.createElement('div');
    cacheHint.className = 'hint';
    cacheHint.style.fontSize = '12px';
    cacheHint.style.color = 'var(--muted)';
    cacheHint.textContent = t('global.cacheHint');
    body.appendChild(cacheHint);

    const sizeLine = document.createElement('div');
    sizeLine.className = 'statusline';
    body.appendChild(sizeLine);
    store.modelCacheSize().then((sz) => {
      sizeLine.textContent = sz >= 0 ? (sz ? `${(sz / 1048576).toFixed(1)} MB cached` : 'model not cached yet') : '';
    });

    const clear = document.createElement('button');
    clear.className = 'iconbtn danger';
    clear.textContent = t('global.clearCache');
    clear.addEventListener('click', async () => {
      await store.clearModelCache();
      toast(t('global.cleared'), 'ok');
      sizeLine.textContent = 'model not cached yet';
    });
    body.appendChild(clear);

    // opt-in telemetry
    const telRow = document.createElement('div');
    telRow.className = 'ctl-row';
    const telSw = document.createElement('label');
    telSw.className = 'switch';
    const telCb = document.createElement('input');
    telCb.type = 'checkbox';
    telCb.checked = store.getTelemetryEnabled();
    const telTrack = document.createElement('span');
    telTrack.className = 'track';
    telCb.addEventListener('change', () => store.setTelemetryEnabled(telCb.checked));
    telSw.appendChild(telCb);
    telSw.appendChild(telTrack);
    const telTxt = document.createElement('span');
    telTxt.style.fontSize = '13px';
    telTxt.textContent = t('telemetry.enable');
    telCb.setAttribute('aria-label', t('telemetry.enable'));
    telRow.appendChild(telSw);
    telRow.appendChild(telTxt);
    body.appendChild(telRow);
    const telHint = document.createElement('div');
    telHint.className = 'hint';
    telHint.style.fontSize = '12px';
    telHint.style.color = 'var(--muted)';
    telHint.textContent = t('telemetry.enableHint');
    body.appendChild(telHint);

    // telemetry data display / reset
    const telData = document.createElement('div');
    telData.className = 'ctl-row';
    telData.style.flexDirection = 'column';
    telData.style.gap = '6px';
    const telDataLabel = document.createElement('div');
    telDataLabel.style.fontSize = '12px';
    telDataLabel.style.color = 'var(--muted)';
    telDataLabel.textContent = t('telemetry.noData');
    telData.appendChild(telDataLabel);
    body.appendChild(telData);

    const telReset = document.createElement('button');
    telReset.className = 'iconbtn danger';
    telReset.textContent = t('telemetry.reset');
    telReset.addEventListener('click', () => {
      store.resetTelemetry();
      telDataLabel.textContent = t('telemetry.resetDone');
      setTimeout(() => { telDataLabel.textContent = t('telemetry.noData'); }, 1500);
    });
    body.appendChild(telReset);

    // Account and encrypted backups are paused until the crypto design has been
    // independently reviewed. Existing local records are deliberately left intact.
    const accountNotice = document.createElement('div');
    accountNotice.className = 'ctl hint';
    accountNotice.textContent = t('acct.temporarilyUnavailable');
    body.appendChild(accountNotice);

    // export / import
    const ex = document.createElement('button');
    ex.className = 'iconbtn';
    ex.textContent = t('global.export');
    ex.addEventListener('click', () => {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(store.exportBlob());
      a.download = 'tools-ai-settings.json';
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
      toast(t('export.copied'), 'ok');
    });
    body.appendChild(ex);

    const impLabel = document.createElement('label');
    impLabel.className = 'iconbtn';
    impLabel.textContent = t('global.import');
    const impInput = document.createElement('input');
    impInput.type = 'file';
    impInput.accept = 'application/json,.json';
    impInput.className = 'hidden';
    impInput.addEventListener('change', async () => {
      const f = impInput.files[0];
      if (!f) return;
      try {
        await store.importJSON(await f.text());
        toast(t('import.ok'), 'ok');
        setTimeout(() => location.reload(), 600);
      } catch {
        toast(t('import.bad'), 'err');
      }
    });
    impLabel.appendChild(impInput);
    body.appendChild(impLabel);

    const reset = document.createElement('button');
    reset.className = 'iconbtn danger';
    reset.textContent = t('global.reset');
    reset.addEventListener('click', async () => {
      store.resetEverything();
      await store.clearModelCache();
      toast(t('global.resetDone'), 'ok');
      setTimeout(() => location.reload(), 600);
    });
    foot.appendChild(reset);
    const close = document.createElement('button');
    close.className = 'iconbtn primary';
    close.textContent = t('settings.close');
    close.addEventListener('click', closeDrawer);
    foot.appendChild(close);
  });
}

/* ---------------------------------------------------------- boot */
async function boot() {
  store.loadAll();
  const g = store.getGlobal('theme');
  applyTheme(g === 'dark' ? 'dark' : 'light');
  setLang(store.getGlobal('lang') || 'en');
  document.documentElement.lang = getLang();
  sweepI18n();
  $('#langBtn').textContent = getLang() === 'bn' ? 'EN' : 'বাং';
  $('#langBtn').addEventListener('click', () => {
    store.setGlobal('lang', getLang() === 'bn' ? 'en' : 'bn');
    location.reload();
  });
  $('#themeBtn').addEventListener('click', () => {
    const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    store.setGlobal('theme', next);
    applyTheme(next);
  });
  $('#settingsBtn').addEventListener('click', () => openGlobalDrawer(null));
  $('#clearHistoryBtn').addEventListener('click', clearHistory);
  document.addEventListener('toolsai:history', renderRecentHistory);
  document.addEventListener('toolsai:language', renderRecentHistory);

  store.registerSW();
  const registry = await store.getRegistry();
  renderRecentHistory();
  renderTools(registry);

  const categorySelect = $('#toolCategory');
  if (categorySelect) categorySelect.addEventListener('change', () => {
    categoryFilter = categorySelect.value;
    renderTools(registry);
  });

  // Search
  const searchInput = $('#toolSearch');
  if (searchInput) {
    searchInput.addEventListener('input', (e) => {
      searchFilter = e.target.value;
      showFavorites = false;
      $('#favsBtn').classList.toggle('active', showFavorites);
      $('#clearSearchBtn').style.display = searchFilter ? '' : 'none';
      renderTools(registry);
    });
    $('#clearSearchBtn').addEventListener('click', () => {
      searchInput.value = '';
      searchFilter = '';
      $('#clearSearchBtn').style.display = 'none';
      renderTools(registry);
    });
  }

  // Favorites toggle
  $('#favsBtn').addEventListener('click', () => {
    showFavorites = !showFavorites;
    $('#favsBtn').classList.toggle('active', showFavorites);
    if (showFavorites) {
      searchInput.value = '';
      searchFilter = '';
      $('#clearSearchBtn').style.display = 'none';
    }
    renderTools(registry);
  });
  $('#svcVersion').textContent = registry.service.version;
  $('#svcTagline').textContent = pick(registry.service, 'tagline');
  document.title = `${registry.service.name} — ${t('nav.tools')}`;
}

boot().catch((e) => {
  console.error(e);
  toast(t('err.registry', { msg: e.message }), 'err');
});