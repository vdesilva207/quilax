/** Store / download links for invitees without the app. */
export const APP_STORE_URL =
  process.env.EXPO_PUBLIC_APP_STORE_URL ||
  'https://apps.apple.com/app/quilax';

export const PLAY_STORE_URL =
  process.env.EXPO_PUBLIC_PLAY_STORE_URL ||
  'https://play.google.com/store/apps/details?id=com.quilax.app';

/** Public web host for shareable quiz links (marketing site with /quiz/:id landing). */
export function getPublicWebOrigin() {
  const fromEnv = (process.env.EXPO_PUBLIC_WEB_URL || '').replace(/\/$/, '');
  if (fromEnv) return fromEnv;

  // Native / TF builds: always point to the public marketing host.
  // Web: prefer current origin only when it is already a public appquilax host.
  if (typeof window !== 'undefined' && window.location?.origin) {
    const origin = window.location.origin.replace(/\/$/, '');
    try {
      const host = new URL(origin).hostname;
      if (
        host === 'appquilax.com' ||
        host === 'www.appquilax.com' ||
        /\.appquilax\.com$/i.test(host)
      ) {
        return origin;
      }
    } catch {
      /* ignore */
    }
  }

  return 'https://appquilax.com';
}

export function buildQuizShareUrl(quizId: string | number) {
  return `${getPublicWebOrigin()}/quiz/${quizId}`;
}
