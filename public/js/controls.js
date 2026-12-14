/* Tools AI — schema-driven settings controls (shared by dashboard drawer + tool sidebar) */
import { t, pick, getLang } from './i18n.js';

let controlId = 0;

const GROUP_LABELS = {
  execution: { en: 'Execution', bn: 'চালান' },
  mask: { en: 'Mask shaping', bn: 'মাস্ক শেপিং' },
  output: { en: 'Output', bn: 'আউটপুট' },
  layout: { en: 'Layout', bn: 'লেআউট' },
  detection: { en: 'Detection', bn: 'শনাক্তকরণ' },
  blur: { en: 'Blur', bn: 'ব্লার' },
  compression: { en: 'Compression', bn: 'কম্প্রেশন' },
  adjust: { en: 'Adjustments', bn: 'সমন্বয়' },
  transform: { en: 'Transform', bn: 'রূপান্তর' },
  crop: { en: 'Crop', bn: 'ক্রপ' },
  filter: { en: 'Filter', bn: 'ফিল্টার' },
  text: { en: 'Text', bn: 'টেক্সট' },
  position: { en: 'Position', bn: 'অবস্থান' },
  border: { en: 'Border', bn: 'বর্ডার' },
};

/**
 * Render schema-driven controls into `container`.
 * @param {Array} schema  tool.settings entries
 * @param {Object} values current effective values
 * @param {Object} opts   { onChange(key, value), only: [keys], groups: [groupNames] }
 * @returns {Object} { setValue(key, value) } to update displays programmatically
 */
export function renderControls(container, schema, values, opts = {}) {
  const onChange = opts.onChange || (() => {});
  const refs = {};
  container.innerHTML = '';
  let lastGroup = null;
  for (const s of schema) {
    if (opts.only && !opts.only.includes(s.key)) continue;
    if (opts.groups && !opts.groups.includes(s.group)) continue;
    const gLabel = (GROUP_LABELS[s.group] || {})[getLang() === 'bn' ? 'bn' : 'en'] || s.group;
    if (s.group !== lastGroup) {
      lastGroup = s.group;
      const gt = document.createElement('div');
      gt.className = 'ctl group-title';
      gt.textContent = gLabel;
      container.appendChild(gt);
    }
    container.appendChild(buildControl(s, values[s.key], (v) => {
      values[s.key] = v;
      onChange(s.key, v);
    }, refs));
  }
  return {
    setValue(key, value) {
      values[key] = value;
      if (refs[key]) refs[key].sync(value);
    },
  };
}

function buildControl(s, value, onChange, refs) {
  const key = s.key;
  const wrap = document.createElement('div');
  wrap.className = 'ctl';
  const lbl = document.createElement('label');
  const id = `toolsai-control-${++controlId}`;
  lbl.htmlFor = id;
  lbl.className = 'lbl';
  const name = document.createElement('span');
  name.textContent = pick(s, 'label');
  lbl.appendChild(name);
  const val = document.createElement('span');
  val.className = 'val';
  wrap.appendChild(lbl);

  let input;
  const fmt = (v) => (typeof v === 'number' ? (s.step < 0.1 ? v.toFixed(2) : String(v)) : v);

  if (s.type === 'slider') {
    input = document.createElement('input');
    input.type = 'range';
    input.min = s.min;
    input.max = s.max;
    input.step = s.step;
    input.value = value;
    val.textContent = fmt(value);
    lbl.appendChild(val);
    input.addEventListener('input', () => {
      val.textContent = fmt(Number(input.value));
      onChange(Number(input.value));
    });
  } else if (s.type === 'select') {
    input = document.createElement('select');
    for (const o of s.options) {
      const op = document.createElement('option');
      op.value = o.value;
      op.textContent = pick(o, 'label');
      input.appendChild(op);
    }
    input.value = value;
    input.addEventListener('change', () => onChange(input.value));
  } else if (s.type === 'color') {
    input = document.createElement('input');
    input.type = 'color';
    input.value = value;
    input.addEventListener('input', () => onChange(input.value));
  } else if (s.type === 'toggle') {
    const row = document.createElement('div');
    row.className = 'ctl-row';
    const sw = document.createElement('label');
    sw.className = 'switch';
    input = document.createElement('input');
    input.type = 'checkbox';
    input.checked = value === true || value === 'true';
    input.id = id;
    const track = document.createElement('span');
    track.className = 'track';
    input.addEventListener('change', () => onChange(input.checked));
    sw.appendChild(input);
    sw.appendChild(track);
    const txt = document.createElement('span');
    txt.style.fontSize = '13px';
    txt.textContent = pick(s, 'hint') || '';
    row.appendChild(sw);
    row.appendChild(txt);
    wrap.appendChild(row);
    // NOTE: `s` is the loop variable of renderControls, not visible here — the old
    // code referenced it and threw a ReferenceError for every toggle control.
    refs[key] = { sync(v) { input.checked = v === true || v === 'true'; } };
    return wrap;
  } else {
    input = document.createElement('input');
    input.type = 'text';
    input.value = value ?? '';
    input.addEventListener('input', () => onChange(input.value));
  }
  input.id = id;
  wrap.appendChild(input);
  if (s.hint) {
    const hint = document.createElement('div');
    hint.className = 'hint';
    hint.textContent = pick(s, 'hint');
    wrap.appendChild(hint);
  }
  refs[s.key] = {
    sync(v) {
      input.value = v;
      if (s.type === 'slider') val.textContent = fmt(v);
    },
  };
  return wrap;
}