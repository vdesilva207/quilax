import { Platform } from 'react-native';

/** App Store 3.1.1: SSO from iOS app → withdraw-only (no IBAN deposit). */
export const IOS_APP_SESSION_KEY = 'quilax_wallet_from_ios';

export function markIosAppSession() {
  if (Platform.OS !== 'web') return;
  try {
    if (typeof sessionStorage !== 'undefined') {
      sessionStorage.setItem(IOS_APP_SESSION_KEY, '1');
    }
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(IOS_APP_SESSION_KEY, '1');
    }
  } catch {
    /* ignore */
  }
}

export function clearIosAppSession() {
  if (Platform.OS !== 'web') return;
  try {
    if (typeof sessionStorage !== 'undefined') {
      sessionStorage.removeItem(IOS_APP_SESSION_KEY);
    }
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(IOS_APP_SESSION_KEY);
    }
  } catch {
    /* ignore */
  }
}

export function isFromIosApp(): boolean {
  if (Platform.OS !== 'web') return false;
  try {
    if (
      typeof sessionStorage !== 'undefined' &&
      sessionStorage.getItem(IOS_APP_SESSION_KEY) === '1'
    ) {
      return true;
    }
    if (
      typeof localStorage !== 'undefined' &&
      localStorage.getItem(IOS_APP_SESSION_KEY) === '1'
    ) {
      return true;
    }
  } catch {
    /* ignore */
  }
  return false;
}
