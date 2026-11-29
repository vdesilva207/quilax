import { API_BASE_URL } from '@/lib/api';
import { getAdminToken } from '@/lib/adminSession';

async function parseResponse(response: Response) {
  const text = await response.text();
  let data: any = {};
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = { raw: text };
  }
  if (!response.ok) {
    const err: any = new Error(data?.error || data?.message || 'Admin request failed');
    err.status = response.status;
    err.payload = data;
    throw err;
  }
  return data;
}

export async function adminRequest(path: string, init: RequestInit = {}) {
  const token = await getAdminToken();
  if (!token) {
    const err: any = new Error('Sesión admin expirada');
    err.status = 401;
    throw err;
  }
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(init.headers as Record<string, string>),
    Authorization: `Bearer ${token}`,
  };
  const response = await fetch(`${API_BASE_URL}${path}`, {
    ...init,
    headers,
  });
  return parseResponse(response);
}

export async function adminGet(path: string) {
  return adminRequest(path, { method: 'GET' });
}

export async function adminPost(path: string, body?: unknown) {
  return adminRequest(path, {
    method: 'POST',
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
}
