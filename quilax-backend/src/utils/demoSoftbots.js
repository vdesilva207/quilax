/** Soft-launch App Review demo bots — never win real prizes. */

export const DEMO_SOFTBOT_EMAIL_DOMAIN = 'demo.appquilax.com';
export const DEMO_SOFTBOT_EMAIL_PREFIX = 'softbot';
export const DEMO_SOFTBOT_PASSWORD = 'SoftbotDemo1!';
export const DEFAULT_DEMO_SOFTBOT_COUNT = 150;

const NICK_STEMS = [
  'ana', 'luis', 'maria', 'carlos', 'laura', 'pedro', 'sofia', 'diego', 'elena', 'javi',
  'paula', 'migue', 'lucia', 'andre', 'carmen', 'hugo', 'irene', 'pablo', 'clara', 'raul',
  'nora', 'oscar', 'ines', 'tomas', 'vera', 'alvaro', 'nuria', 'ivan', 'celia', 'bruno',
];
const NICK_TAGS = [
  'quiz', 'rapido', 'top', 'live', 'mente', 'cult', 'pro', 'es', 'win', 'flash',
  'brain', 'nights', 'daily', 'mode', 'play',
];

export function softbotEmail(n) {
  const i = String(Number(n)).padStart(3, '0');
  return `${DEMO_SOFTBOT_EMAIL_PREFIX}${i}@${DEMO_SOFTBOT_EMAIL_DOMAIN}`;
}

/**
 * Public handle — must not look like a bot (no "softbot" / demo domain).
 * Deterministic from index so re-seeds stay stable.
 */
export function softbotUsername(n) {
  const i = Math.max(1, Number(n) || 1);
  const stem = NICK_STEMS[(i - 1) % NICK_STEMS.length];
  const tag = NICK_TAGS[i % NICK_TAGS.length];
  const suffix = 10 + ((i * 13) % 89); // 10–98
  return `${stem}_${tag}${suffix}`;
}

export function isLegacySoftbotUsername(username) {
  const u = String(username || '').toLowerCase().trim();
  return u.startsWith('softbot') || /^softbot\d+/i.test(u);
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
