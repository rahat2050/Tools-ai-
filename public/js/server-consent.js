import { t } from './i18n.js';

// Consent is scoped to this tab session; declining never sends the image.
export function ensureServerConsent() {
  const key = 'toolsai.server-upload-consent.v1';
  try { if (window.sessionStorage.getItem(key) === 'yes') return true; } catch {}
  if (!window.confirm(t('privacy.serverConsent'))) return false;
  try { window.sessionStorage.setItem(key, 'yes'); } catch {}
  return true;
}
