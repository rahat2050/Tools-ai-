/* Tools AI — dashboard: tool registry cards, per-tool enable + settings, global settings */
import { t, pick, setLang, getLang } from './i18n.js';
import * as store from './store.js';
import { renderControls } from './controls.js';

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

/* ---------------------------------------------------------- tool cards */
function renderTools(registry) {
  const grid = $('#toolGrid');
  grid.innerHTML = '';

  const favs = getFavorites();
  const searchLower = searchFilter.toLowerCase();

  const filtered = registry.tools.filter((tool) => {
    if (showFavorites && !favs.includes(tool.id)) return false;
    if (searchLower) {
      const haystack = ((tool.name || '') + ' ' + (tool.description || '') + ' ' + (tool.tags || []).join(' ')).toLowerCase();
      if (!haystack.includes(searchLower)) return false;
    }
    return true;
  });

  if (filtered.length === 0 && (searchLower || showFavorites)) {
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
    const h3 = document.createElement('h3');
    h3.textContent = pick(tool, 'name');
    const badge = document.createElement('span');
    badge.className = 'badge ' + (planned ? 'soon' : isBeta ? 'beta' : enabled ? 'live' : '');
    badge.textContent = planned ? t('tools.soon') : isBeta ? t('tools.beta') : enabled ? 'live' : t('tools.disabled');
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
  const backdrop = document.createElement('div');
  backdrop.className = 'drawer-backdrop open';
  const drawer = document.createElement('div');
  drawer.className = 'drawer';
  const h2 = document.createElement('h2');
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
    if (e.key === 'Escape') closeDrawer();
  };
  document.addEventListener('keydown', onKey);
  drawerController = { backdrop, onKey };
  bodyBuilder(body, foot);
  return { body, foot };
}
function closeDrawer() {
  if (!drawerController) return;
  document.removeEventListener('keydown', drawerController.onKey);
  drawerController.backdrop.remove();
  drawerController = null;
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
      const lbl = document.createElement('div');
      lbl.className = 'lbl';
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

    // ------------------------------------------------------- account section
    const acctSection = document.createElement('div');
    acctSection.className = 'ctl';
    const acctTitle = document.createElement('div');
    acctTitle.className = 'lbl';
    const acctTitleText = document.createElement('span');
    acctTitleText.textContent = t('acct.title');
    acctTitle.appendChild(acctTitleText);
    body.appendChild(acctTitle);

    const acctCard = document.createElement('div');
    acctCard.className = 'panel';
    acctCard.style.padding = '12px';
    acctCard.style.borderRadius = 'var(--radius)';
    acctCard.style.border = '1px solid var(--border)';
    acctCard.style.background = 'var(--panel-2)';
    body.appendChild(acctCard);

    function renderAccountUI() {
      acctCard.innerHTML = '';
      const acct = store.getAccount();
      if (!acct) {
        const hint = document.createElement('div');
        hint.style.fontSize = '12.5px';
        hint.style.color = 'var(--muted)';
        hint.textContent = t('acct.notSignedIn');
        acctCard.appendChild(hint);

        const signUpBtn = document.createElement('button');
        signUpBtn.className = 'iconbtn primary';
        signUpBtn.textContent = t('acct.signUp');
        signUpBtn.addEventListener('click', () => openAccountModal('signup'));
        acctCard.appendChild(signUpBtn);

        const signInBtn = document.createElement('button');
        signInBtn.className = 'iconbtn';
        signInBtn.textContent = t('acct.signIn');
        signInBtn.addEventListener('click', () => openAccountModal('signin'));
        acctCard.appendChild(signInBtn);
        return;
      }

      const welcome = document.createElement('div');
      welcome.style.fontSize = '13px';
      welcome.style.fontWeight = '600';
      welcome.textContent = t('acct.signedInAs', { username: acct.username });
      acctCard.appendChild(welcome);

      const created = document.createElement('div');
      created.style.fontSize = '11px';
      created.style.color = 'var(--muted)';
      created.textContent = new Date(acct.createdAt).toLocaleDateString();
      acctCard.appendChild(created);

      const signOutBtn = document.createElement('button');
      signOutBtn.className = 'iconbtn danger';
      signOutBtn.textContent = t('acct.signOut');
      signOutBtn.addEventListener('click', async () => {
        store.signOut();
        renderAccountUI();
        toast(t('acct.signedOut'), 'ok');
      });
      acctCard.appendChild(signOutBtn);

      const changePwdBtn = document.createElement('button');
      changePwdBtn.className = 'iconbtn';
      changePwdBtn.textContent = t('acct.changePassword');
      changePwdBtn.addEventListener('click', () => openAccountModal('changepwd'));
      acctCard.appendChild(changePwdBtn);

      const backupSection = document.createElement('div');
      backupSection.style.marginTop = '10px';
      const backupHint = document.createElement('div');
      backupHint.style.fontSize = '12px';
      backupHint.style.color = 'var(--muted)';
      backupHint.textContent = t('acct.backupHint');
      backupSection.appendChild(backupHint);

      const exportBtn = document.createElement('button');
      exportBtn.className = 'iconbtn';
      exportBtn.textContent = t('acct.exportBackup');
      exportBtn.addEventListener('click', async () => {
        const pwd = prompt('Enter a backup password (8+ chars):');
        if (!pwd) return;
        try {
          const blob = await store.exportEncryptedBackup(pwd);
          const jsonStr = JSON.stringify(blob, null, 2);
          const a = document.createElement('a');
          a.href = URL.createObjectURL(new Blob([jsonStr], { type: 'application/json' }));
          a.download = `tools-ai-backup-${acct.username}-${Date.now()}.json`;
          a.click();
          setTimeout(() => URL.revokeObjectURL(a.href), 5000);
          toast('Backup exported', 'ok');
        } catch (e) {
          toast(e.message, 'err');
        }
      });
      backupSection.appendChild(exportBtn);

      const importLabel = document.createElement('label');
      importLabel.className = 'iconbtn';
      importLabel.textContent = t('acct.importBackup');
      const importInput = document.createElement('input');
      importInput.type = 'file';
      importInput.accept = 'application/json,.json';
      importInput.className = 'hidden';
      importInput.addEventListener('change', async () => {
        const f = importInput.files[0];
        if (!f) return;
        const pwd = prompt('Enter the backup password:');
        if (!pwd) return;
        try {
          const text = await f.text();
          const blob = JSON.parse(text);
          await store.importEncryptedBackup(blob, pwd);
          toast(t('acct.settingsRestored'), 'ok');
          renderAccountUI();
        } catch (e) {
          toast(e.message, 'err');
        }
      });
      importLabel.appendChild(importInput);
      backupSection.appendChild(importLabel);
      acctCard.appendChild(backupSection);
    }

    renderAccountUI();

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

/* ------------------------------------------------------- account modal */
let accountModal = null;

function closeAccountModal() {
  if (accountModal) {
    accountModal.backdrop.remove();
    accountModal = null;
  }
}

function openAccountModal(mode) {
  closeAccountModal();
  const isSignup = mode === 'signup';
  const isSignin = mode === 'signin';
  const isChangePwd = mode === 'changepwd';

  const backdrop = document.createElement('div');
  backdrop.className = 'drawer-backdrop open';
  const drawer = document.createElement('div');
  drawer.className = 'drawer';
  const h2 = document.createElement('h2');
  h2.textContent = isSignup ? t('acct.signUp') : isSignin ? t('acct.signIn') : t('acct.changePassword');
  const sub = document.createElement('div');
  sub.className = 'sub';
  sub.textContent = isSignup
    ? t('acct.accountCreated')
    : isSignin
    ? t('acct.signedIn')
    : t('acct.changePassword');
  drawer.appendChild(h2);
  drawer.appendChild(sub);

  const form = document.createElement('form');
  form.style.display = 'flex';
  form.style.flexDirection = 'column';
  form.style.gap = '10px';

  const makeInput = (labelKey, type, placeholder) => {
    const row = document.createElement('div');
    row.className = 'ctl';
    const lbl = document.createElement('label');
    lbl.textContent = t(labelKey);
    lbl.style.display = 'block';
    lbl.style.fontSize = '12.5px';
    lbl.style.marginBottom = '4px';
    const input = document.createElement('input');
    input.type = type;
    input.placeholder = placeholder;
    input.className = 'sel';
    input.style.width = '100%';
    row.appendChild(lbl);
    row.appendChild(input);
    return { row, input };
  };

  const fields = {};
  fields.username = makeInput('acct.username', 'text', 'choose a username');
  fields.password = makeInput('acct.password', 'password', 'at least 8 characters');
  if (isSignup) {
    fields.confirm = makeInput('acct.confirmPassword', 'password', 'confirm your password');
  }
  if (isChangePwd) {
    fields.current = makeInput('acct.currentPassword', 'password', 'current password');
    fields.newpw = makeInput('acct.newPassword', 'password', 'new password (8+ chars)');
  }

  for (const f of Object.values(fields)) {
    form.appendChild(f.row);
  }

  const errDiv = document.createElement('div');
  errDiv.style.color = 'var(--danger)';
  errDiv.style.fontSize = '12px';
  errDiv.style.height = '16px';
  form.appendChild(errDiv);

  const btnRow = document.createElement('div');
  btnRow.className = 'ctl-row';
  btnRow.style.justifyContent = 'flex-end';
  const cancelBtn = document.createElement('button');
  cancelBtn.className = 'iconbtn';
  cancelBtn.textContent = t('common.cancel');
  cancelBtn.type = 'button';
  cancelBtn.addEventListener('click', closeAccountModal);
  const submitBtn = document.createElement('button');
  submitBtn.className = 'iconbtn primary';
  submitBtn.textContent = isSignup ? t('acct.signUp') : isSignin ? t('acct.signIn') : t('acct.changePassword');
  submitBtn.type = 'submit';
  btnRow.appendChild(cancelBtn);
  btnRow.appendChild(submitBtn);
  form.appendChild(btnRow);

  drawer.appendChild(form);
  backdrop.appendChild(drawer);
  document.body.appendChild(backdrop);

  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop) closeAccountModal();
  });
  const onKey = (e) => { if (e.key === 'Escape') closeAccountModal(); };
  document.addEventListener('keydown', onKey);

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    errDiv.textContent = '';
    try {
      if (isSignup) {
        const u = fields.username.input.value.trim();
        const p = fields.password.input.value;
        const cp = fields.confirm.input.value;
        if (p !== cp) throw new Error('Passwords do not match.');
        await store.createAccount(u, p);
        closeAccountModal();
        renderAccountUI();
        toast(t('acct.accountCreated'), 'ok');
      } else if (isSignin) {
        const u = fields.username.input.value.trim();
        const p = fields.password.input.value;
        await store.signIn(u, p);
        closeAccountModal();
        renderAccountUI();
        toast(t('acct.signedIn'), 'ok');
      } else {
        const cp = fields.current.input.value;
        const np = fields.newpw.input.value;
        await store.changePassword(cp, np);
        closeAccountModal();
        renderAccountUI();
        toast('Password changed', 'ok');
      }
    } catch (err) {
      errDiv.textContent = err.message;
    }
  });

  accountModal = { backdrop, onKey };
}

/* ---------------------------------------------------------- boot */
async function boot() {
  store.loadAll();
  const g = store.getGlobal('theme');
  applyTheme(g === 'dark' ? 'dark' : 'light');
  setLang(store.getGlobal('lang') || 'en');
  document.documentElement.lang = getLang();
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
  // Apply static i18n labels (skip buttons that have custom short labels)
  for (const el of document.querySelectorAll('[data-i18n]')) {
    if (el.id === 'langBtn' || el.id === 'themeBtn') continue;
    el.textContent = t(el.dataset.i18n);
  }

  store.registerSW();
  const registry = await store.getRegistry();
  renderTools(registry);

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
  toast('Failed to load tool registry: ' + e.message, 'err');
});