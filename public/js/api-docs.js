import { bootChrome } from './ui.js';
import { t } from './i18n.js';

bootChrome();
const list = document.getElementById('apiEndpointList');

try {
  const response = await fetch('/openapi.json', { headers: { Accept: 'application/json' } });
  if (!response.ok) throw new Error('HTTP ' + response.status);
  const spec = await response.json();
  const fragment = document.createDocumentFragment();
  for (const [path, operations] of Object.entries(spec.paths || {})) {
    for (const [method, operation] of Object.entries(operations)) {
      if (!['get', 'post', 'delete'].includes(method)) continue;
      const article = document.createElement('article');
      article.className = 'api-endpoint';
      const heading = document.createElement('h2');
      const verb = document.createElement('span');
      verb.className = 'api-method';
      verb.textContent = method.toUpperCase();
      const route = document.createElement('code');
      route.className = 'api-path';
      route.textContent = path;
      heading.append(verb, route);
      article.appendChild(heading);
      const summary = document.createElement('p');
      summary.textContent = operation.summary || operation.operationId || '';
      article.appendChild(summary);
      if (operation.description) {
        const description = document.createElement('p');
        description.textContent = operation.description;
        article.appendChild(description);
      }
      fragment.appendChild(article);
    }
  }
  list.replaceChildren(fragment);
  if (!list.children.length) throw new Error('OpenAPI document contains no supported operations');
} catch (error) {
  const alert = document.createElement('p');
  alert.className = 'api-doc-error';
  alert.setAttribute('role', 'alert');
  alert.textContent = t('api.loadError');
  list.replaceChildren(alert);
  console.warn('API documentation failed to load:', error.message);
}
