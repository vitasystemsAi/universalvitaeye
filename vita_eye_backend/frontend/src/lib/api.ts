import type { PageMeta } from './types';

const BASE = '/api/v1';

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public details?: unknown,
  ) {
    super(message);
    this.name = 'ApiError';
  }

  /** Field-level validation messages keyed by path (for forms). */
  fieldErrors(): Record<string, string> {
    if (!Array.isArray(this.details)) return {};
    const out: Record<string, string> = {};
    for (const d of this.details as Array<{ path?: string; message?: string }>) {
      if (d?.path && d.message && !out[d.path]) out[d.path] = d.message;
    }
    return out;
  }
}

export interface ApiResult<T> {
  data: T;
  meta?: PageMeta;
  raw: Record<string, unknown>;
}

export type Query = Record<string, string | number | boolean | null | undefined | string[]>;

function readCookie(name: string): string | null {
  if (typeof document === 'undefined') return null;
  const m = document.cookie.match(new RegExp(`(?:^|; )${name}=([^;]*)`));
  return m ? decodeURIComponent(m[1]) : null;
}

export function buildQuery(q?: Query): string {
  if (!q) return '';
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(q)) {
    if (v === undefined || v === null || v === '') continue;
    if (Array.isArray(v)) {
      if (v.length) params.set(k, v.join(','));
    } else params.set(k, String(v));
  }
  const s = params.toString();
  return s ? `?${s}` : '';
}

let csrfPromise: Promise<void> | null = null;
async function ensureCsrf(force = false): Promise<string> {
  if (!force) {
    const existing = readCookie('vita_csrf');
    if (existing) return existing;
  }
  csrfPromise ??= fetch(`${BASE}/auth/csrf`, { credentials: 'same-origin', cache: 'no-store' }).then(() => undefined);
  try {
    await csrfPromise;
  } finally {
    csrfPromise = null;
  }
  return readCookie('vita_csrf') ?? '';
}

/** `rejected`: the server ended the session. `unavailable`: no usable answer, the session may still be valid. */
export type RefreshOutcome = 'refreshed' | 'rejected' | 'unavailable';

const REFRESHED_AT_KEY = 'vita-eye.refreshed-at';

function lastRefreshAt(): number {
  try {
    return Number(window.localStorage.getItem(REFRESHED_AT_KEY)) || 0;
  } catch {
    return 0;
  }
}

async function postRefresh(): Promise<RefreshOutcome> {
  const send = async (force: boolean) =>
    fetch(`${BASE}/auth/refresh`, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'X-CSRF-Token': await ensureCsrf(force) },
    });
  let res = await send(false);
  if (res.status === 403) res = await send(true); // stale CSRF cookie
  if (res.ok) {
    try {
      window.localStorage.setItem(REFRESHED_AT_KEY, String(Date.now()));
    } catch {
      /* storage unavailable */
    }
    return 'refreshed';
  }
  return res.status === 401 ? 'rejected' : 'unavailable';
}

/**
 * Tabs share one refresh token and it works only once, so two tabs refreshing together would look
 * like token theft to the server and end every session. The lock lets one tab refresh while the
 * others wait and then use its result.
 */
async function refreshAcrossTabs(): Promise<RefreshOutcome> {
  if (typeof navigator === 'undefined' || !navigator.locks) return postRefresh();
  const startedAt = Date.now();
  return navigator.locks.request('vita-eye.refresh', async () => (lastRefreshAt() >= startedAt ? 'refreshed' : postRefresh()));
}

let refreshPromise: Promise<RefreshOutcome> | null = null;
/** Single-flight refresh shared by all concurrent requests (refresh tokens rotate on every use). */
export function refreshSessionOutcome(): Promise<RefreshOutcome> {
  refreshPromise ??= (async () => {
    try {
      return await refreshAcrossTabs();
    } catch {
      return 'unavailable' as const;
    } finally {
      setTimeout(() => (refreshPromise = null), 0);
    }
  })();
  return refreshPromise;
}

export async function refreshSession(): Promise<boolean> {
  return (await refreshSessionOutcome()) === 'refreshed';
}

export const SESSION_EXPIRED_EVENT = 'vita:session-expired';
export const PLATFORM_SESSION_EXPIRED_EVENT = 'vita:platform-session-expired';

interface RequestOptions {
  query?: Query;
  body?: unknown;
  signal?: AbortSignal;
  headers?: Record<string, string>;
  /** Skip the automatic refresh-and-retry on 401 (used by auth endpoints). */
  noRefresh?: boolean;
}

async function request<T>(method: string, path: string, opts: RequestOptions = {}, attempt = 0): Promise<ApiResult<T>> {
  const isForm = typeof FormData !== 'undefined' && opts.body instanceof FormData;
  const headers: Record<string, string> = { Accept: 'application/json', ...(opts.headers ?? {}) };
  if (method !== 'GET' && method !== 'HEAD') headers['X-CSRF-Token'] = await ensureCsrf();
  if (opts.body !== undefined && !isForm) headers['Content-Type'] = 'application/json';

  let res: Response;
  try {
    res = await fetch(`${BASE}${path}${buildQuery(opts.query)}`, {
      method,
      headers,
      credentials: 'same-origin',
      cache: 'no-store',
      signal: opts.signal,
      body: opts.body === undefined ? undefined : isForm ? (opts.body as FormData) : JSON.stringify(opts.body),
    });
  } catch (err) {
    if ((err as Error).name === 'AbortError') throw err;
    throw new ApiError(0, 'NETWORK_ERROR', 'Cannot reach the VITA EYE server. Check your connection.');
  }

  const text = await res.text();
  let json: Record<string, unknown> = {};
  try {
    json = text ? JSON.parse(text) : {};
  } catch {
    json = {};
  }

  if (res.ok) return { data: json.data as T, meta: json.meta as PageMeta | undefined, raw: json };

  const err = (json.error ?? {}) as { code?: string; message?: string; details?: unknown };
  const code = err.code ?? (res.status === 502 || res.status === 504 ? 'DEPENDENCY_UNAVAILABLE' : 'HTTP_ERROR');

  // Platform sessions are a separate, non-refreshable cookie; expiry sends the operator back to the platform login.
  if (res.status === 401 && path.startsWith('/platform/')) {
    if (!opts.noRefresh && typeof window !== 'undefined') window.dispatchEvent(new Event(PLATFORM_SESSION_EXPIRED_EVENT));
  } else if (res.status === 401 && !opts.noRefresh && attempt === 0 && (code === 'TOKEN_EXPIRED' || code === 'UNAUTHENTICATED')) {
    const outcome = await refreshSessionOutcome();
    if (outcome === 'refreshed') return request<T>(method, path, opts, attempt + 1);
    if (outcome === 'unavailable') throw new ApiError(0, 'NETWORK_ERROR', 'Cannot reach the VITA EYE server. Check your connection.');
    if (typeof window !== 'undefined') window.dispatchEvent(new Event(SESSION_EXPIRED_EVENT));
  }
  if (res.status === 403 && code === 'CSRF_INVALID' && attempt === 0) {
    await ensureCsrf(true);
    return request<T>(method, path, opts, attempt + 1);
  }
  throw new ApiError(res.status, code, err.message ?? `Request failed (${res.status})`, err.details);
}

export const api = {
  get: <T>(path: string, query?: Query, signal?: AbortSignal) => request<T>('GET', path, { query, signal }),
  post: <T>(path: string, body?: unknown, opts: Omit<RequestOptions, 'body'> = {}) => request<T>('POST', path, { ...opts, body: body ?? {} }),
  patch: <T>(path: string, body: unknown) => request<T>('PATCH', path, { body }),
  delete: <T>(path: string) => request<T>('DELETE', path),
};

/** Downloads a server-generated file (e.g. CSV export) through the authenticated session. */
export async function downloadFile(path: string, query: Query, fallbackName: string) {
  const doFetch = () => fetch(`${BASE}${path}${buildQuery(query)}`, { credentials: 'same-origin', cache: 'no-store' });
  let res = await doFetch();
  if (res.status === 401 && (await refreshSession())) res = await doFetch();
  if (!res.ok) {
    const json = await res.json().catch(() => ({}));
    throw new ApiError(res.status, json?.error?.code ?? 'HTTP_ERROR', json?.error?.message ?? 'Download failed');
  }
  const name = /filename="([^"]+)"/.exec(res.headers.get('content-disposition') ?? '')?.[1] ?? fallbackName;
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Downloads a file produced by a POST (the body can carry a passphrase that must not sit in the URL). */
export async function downloadBlob(path: string, body: unknown, fallbackName: string) {
  const send = async () => {
    const headers: Record<string, string> = { Accept: '*/*', 'Content-Type': 'application/json', 'X-CSRF-Token': await ensureCsrf() };
    return fetch(`${BASE}${path}`, { method: 'POST', headers, credentials: 'same-origin', cache: 'no-store', body: JSON.stringify(body) });
  };
  let res = await send();
  if (res.status === 401 && (await refreshSession())) res = await send();
  if (!res.ok) {
    const json = await res.json().catch(() => ({}));
    throw new ApiError(res.status, json?.error?.code ?? 'HTTP_ERROR', json?.error?.message ?? 'Download failed', json?.error?.details);
  }
  const name = /filename="([^"]+)"/.exec(res.headers.get('content-disposition') ?? '')?.[1] ?? fallbackName;
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function errorMessage(err: unknown): string {
  if (err instanceof ApiError) return err.message;
  if (err instanceof Error) return err.message;
  return 'Something went wrong';
}
