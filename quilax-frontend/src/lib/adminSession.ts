import secureStorage from '@/lib/secureStorage';

const ADMIN_TOKEN_KEY = 'adminAuthToken';
const ADMIN_EMAIL_KEY = 'adminAuthEmail';

export async function setAdminSession(token: string, email: string) {
  await secureStorage.setItem(ADMIN_TOKEN_KEY, token);
  await secureStorage.setItem(ADMIN_EMAIL_KEY, email || '');
}

export async function getAdminToken() {
  return secureStorage.getItem(ADMIN_TOKEN_KEY);
}

export async function getAdminEmail() {
  return secureStorage.getItem(ADMIN_EMAIL_KEY);
}

export async function clearAdminSession() {
  await secureStorage.removeItem(ADMIN_TOKEN_KEY);
  await secureStorage.removeItem(ADMIN_EMAIL_KEY);
}
