export const API_BASE = (import.meta.env.VITE_API_URL || '').replace(/\/+$/, '');

export function getToken() {
  return localStorage.getItem('ams_admin_token');
}

export function setToken(token) {
  if (token) {
    localStorage.setItem('ams_admin_token', token);
  } else {
    localStorage.removeItem('ams_admin_token');
  }
}

export async function apiRequest(path, options = {}) {
  if (import.meta.env.PROD && !API_BASE) {
    throw new Error(
      'Backend API URL not configured. Add VITE_API_URL in Vercel Project Settings -> Environment Variables (Production) and Redeploy.'
    );
  }
  const token = getToken();
  const headers = {
    ...(options.body instanceof FormData ? {} : { 'Content-Type': 'application/json' }),
    ...(options.headers || {}),
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const res = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers,
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const detail = data?.detail;
    const msg =
      typeof detail === 'string'
        ? detail
        : detail?.message || JSON.stringify(detail) || `Request failed (${res.status})`;
    throw new Error(msg);
  }
  return data;
}
