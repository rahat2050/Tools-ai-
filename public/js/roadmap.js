/* Bilingual roadmap rendered from locale-specific content data. */
import { bootChrome } from './ui.js';
import { getLang, t } from './i18n.js';
import roadmapEn from './roadmap-data.en.js';
import roadmapBn from './roadmap-data.bn.js';

bootChrome();

const categoryLabels = {
  features: { en: 'features', bn: 'বৈশিষ্ট্য' },
  quality: { en: 'quality', bn: 'মান' },
  api: { en: 'API', bn: 'API' },
  reliability: { en: 'reliability', bn: 'নির্ভরযোগ্যতা' },
  devex: { en: 'developer experience', bn: 'ডেভেলপার অভিজ্ঞতা' },
  performance: { en: 'performance', bn: 'গতি' },
  control: { en: 'control', bn: 'নিয়ন্ত্রণ' },
  ux: { en: 'usability', bn: 'ব্যবহারযোগ্যতা' },
  config: { en: 'configuration', bn: 'কনফিগারেশন' },
  security: { en: 'security', bn: 'নিরাপত্তা' },
  platform: { en: 'platform', bn: 'প্ল্যাটফর্ম' },
  infra: { en: 'infrastructure', bn: 'পরিকাঠামো' },
  architecture: { en: 'architecture', bn: 'স্থাপত্য' },
  reach: { en: 'reach', bn: 'বিস্তার' },
  i18n: { en: 'i18n', bn: 'i18n' },
  accessibility: { en: 'accessibility', bn: 'প্রবেশগম্যতা' },
};

function addText(parent, tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  node.textContent = text;
  parent.appendChild(node);
  return node;
}

function renderRoadmap() {
  const lang = getLang() === 'bn' ? 'bn' : 'en';
  const groups = lang === 'bn' ? roadmapBn : roadmapEn;
  const content = document.getElementById('roadmapContent');
  content.replaceChildren();
  for (const group of groups) {
    const section = document.createElement('section');
    section.className = 'rm-section';
    const heading = document.createElement('h2');
    const badge = addText(heading, 'span', `badge ${group.status === 'done' ? 'live' : 'soon'}`,
      group.status === 'done' ? t('roadmap.done') : t('roadmap.later'));
    badge.setAttribute('aria-label', badge.textContent);
    heading.append(' ', group.version);
    section.appendChild(heading);
    addText(section, 'p', 'sub', group.subtitle);
    const list = document.createElement('ul');
    list.className = 'rm-list';
    for (const item of group.items) {
      const row = document.createElement('li');
      row.className = `rm-item ${item.status}`;
      const dot = document.createElement('span');
      dot.className = 'dot';
      dot.setAttribute('aria-hidden', 'true');
      row.appendChild(dot);
      const body = document.createElement('div');
      const category = categoryLabels[item.category]?.[lang] || item.category;
      addText(body, 'div', 'cat', category);
      addText(body, 'div', 'what', item.title);
      addText(body, 'div', 'why', item.detail);
      row.appendChild(body);
      list.appendChild(row);
    }
    section.appendChild(list);
    content.appendChild(section);
  }
}

renderRoadmap();
