/** Soft-launch App Review demo bots — never win real prizes. */

export const DEMO_SOFTBOT_EMAIL_DOMAIN = 'demo.appquilax.com';
export const DEMO_SOFTBOT_EMAIL_PREFIX = 'softbot';
export const DEMO_SOFTBOT_PASSWORD = 'SoftbotDemo1!';
export const DEFAULT_DEMO_SOFTBOT_COUNT = 150;

export function softbotEmail(n) {
  const i = String(Number(n)).padStart(3, '0');
  return `${DEMO_SOFTBOT_EMAIL_PREFIX}${i}@${DEMO_SOFTBOT_EMAIL_DOMAIN}`;
}

export function softbotUsername(n) {
  return `${DEMO_SOFTBOT_EMAIL_PREFIX}${String(Number(n)).padStart(3, '0')}`;
}

export function isDemoSoftbotEmail(email) {
  const e = String(email || '').toLowerCase().trim();
  if (!e) return false;
  if (e.endsWith(`@${DEMO_SOFTBOT_EMAIL_DOMAIN}`)) return true;
  if (e.startsWith(`${DEMO_SOFTBOT_EMAIL_PREFIX}`) && e.includes('@')) return true;
  return false;
}

export function isDemoSoftbotUser(user) {
  return isDemoSoftbotEmail(user?.email);
}
