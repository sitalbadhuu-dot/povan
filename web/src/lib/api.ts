// Thin fetch wrapper. The browser never decides prices, permissions or deadlines; it only
// displays what the API returns.

import { checkServer } from './serverStatus';

export const UNREACHABLE = 'Cannot reach the server. Check your connection and try again.';
/** The server's words for an unexpected failure (server/src/lib/core.ts). */
export const SERVER_FAILED = 'Something went wrong on our side. Please try again.';

export class ApiError extends Error {
  constructor(public status: number, message: string, public details?: { fieldErrors?: Record<string, string[]>; formErrors?: string[] }) {
    super(message);
  }
}

let tokenProvider: () => Promise<string | null> = async () => localStorage.getItem('ph_token');
export function setTokenProvider(fn: () => Promise<string | null>) {
  tokenProvider = fn;
}

async function request<T>(method: string, url: string, body?: unknown): Promise<T> {
  const token = await tokenProvider();
  const headers: Record<string, string> = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  let payload: BodyInit | undefined;
  if (body instanceof FormData) payload = body;
  else if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
    payload = JSON.stringify(body);
  }
  let res: Response;
  try {
    res = await fetch(`/api${url}`, { method, headers, body: payload });
  } catch {
    checkServer();
    throw new ApiError(0, UNREACHABLE);
  }
  const isJson = res.headers.get('content-type')?.includes('application/json');
  const data = isJson ? await res.json() : null;
  if (!res.ok) {
    // Not an answer from our API: the web server in front of it says that the app is not running.
    if (res.status >= 500 && !isJson) { checkServer(); throw new ApiError(res.status, UNREACHABLE); }
    if (res.status === 401 && token) window.dispatchEvent(new Event('ph:unauthorized'));
    throw new ApiError(res.status, data?.error ?? `Request failed (${res.status})`, data?.details);
  }
  if (method !== 'GET' && (url.startsWith('/cart') || url.startsWith('/orders/checkout'))) window.dispatchEvent(new Event('ph:cart'));
  return data as T;
}

export const api = {
  get: <T>(url: string) => request<T>('GET', url),
  post: <T>(url: string, body?: unknown) => request<T>('POST', url, body ?? {}),
  put: <T>(url: string, body?: unknown) => request<T>('PUT', url, body ?? {}),
  patch: <T>(url: string, body?: unknown) => request<T>('PATCH', url, body ?? {}),
  delete: <T>(url: string) => request<T>('DELETE', url),
};

/** Downloads a protected file (PDF/CSV/XLSX) with the auth header and saves it. */
export async function download(url: string, filename: string) {
  const token = await tokenProvider();
  const res = await fetch(`/api${url}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
  if (!res.ok) {
    const data = await res.json().catch(() => null);
    throw new ApiError(res.status, data?.error ?? 'Download failed');
  }
  const blob = await res.blob();
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

export async function uploadFile(file: File, scope: 'PRIVATE' | 'PUBLIC' = 'PRIVATE') {
  const fd = new FormData();
  fd.append('file', file);
  fd.append('scope', scope);
  return request<{ id: string; fileName: string; size: number; mimeType: string }>('POST', '/files', fd);
}

export function qs(params: Record<string, string | number | boolean | undefined | null>) {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== '') p.set(k, String(v));
  const s = p.toString();
  return s ? `?${s}` : '';
}
