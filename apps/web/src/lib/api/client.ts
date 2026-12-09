import type { ErrorBody, AuthResponse } from '@dt/shared';

const BASE = '/api/v1';

// Access token lives in module memory only (never localStorage / cookies readable by JS).
let accessToken: string | null = null;
let onSession: ((r: AuthResponse | null) => void) | null = null;
let refreshing: Promise<AuthResponse | null> | null = null;

export const getAccessToken = () => accessToken;
export const setAccessToken = (t: string | null) => { accessToken = t; };
/** AuthProvider registers here to learn about refreshed / lost sessions. */
export const subscribeSession = (fn: typeof onSession) => { onSession = fn; };

export class HttpError extends Error {
  constructor(public status: number, message: string, public details?: string[]) { super(message); }
}

async function toError(res: Response): Promise<HttpError> {
  const body = (await res.json().catch(() => ({}))) as Partial<ErrorBody>;
  const msg = Array.isArray(body.message) ? body.message.join(', ') : body.message;
  const details = Array.isArray(body.details) ? (body.details as unknown[]).map(String) : undefined;
  return new HttpError(res.status, msg ?? res.statusText, details);
}

/** Bump on login/logout: refresh results from an older generation are discarded. */
let generation = 0;
export function bumpGeneration() {
  generation++;
  refreshing = null; // never join a refresh started under an older session
}

/**
 * Serialize the refresh request across tabs of the same origin (Web Locks). The refresh cookie rotates and is shared
 * by all tabs: two tabs refreshing at once would present the same token, and the server treats the second as a replay
 * and revokes the family. Under the lock the later tab reads the cookie the earlier tab just received.
 */
function postRefresh(): Promise<Response> {
  const call = () => fetch(`${BASE}/auth/refresh`, { method: 'POST', credentials: 'include' });
  const locks = typeof navigator !== 'undefined' ? navigator.locks : undefined;
  return locks ? (locks.request('dt-auth-refresh', call) as unknown as Promise<Response>) : call();
}

/** Single-flight refresh: concurrent callers share one request (refresh token rotates). */
export function refreshSession(): Promise<AuthResponse | null> {
  if (refreshing) return refreshing;
  const gen = generation;
  const self: { p?: Promise<AuthResponse | null> } = {};
  const p = (async () => {
    try {
      const res = await postRefresh();
      if (!res.ok) throw new HttpError(res.status, res.statusText);
      const data = (await res.json()) as AuthResponse;
      if (gen !== generation) return null; // stale: a login/logout happened meanwhile
      accessToken = data.accessToken;
      onSession?.(data);
      return data;
    } catch {
      if (gen !== generation) return null;
      accessToken = null;
      onSession?.(null);
      return null;
    } finally {
      if (refreshing === self.p) refreshing = null;
    }
  })();
  self.p = p;
  refreshing = p;
  return p;
}

function send(path: string, init: RequestInit): Promise<Response> {
  const headers = new Headers(init.headers);
  if (init.body) headers.set('Content-Type', 'application/json');
  if (accessToken) headers.set('Authorization', `Bearer ${accessToken}`);
  return fetch(`${BASE}${path}`, { ...init, headers, credentials: 'include' });
}

export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const gen = generation;
  let res = await send(path, init);
  if (res.status === 401 && !path.startsWith('/auth/')) {
    if (await refreshSession()) {
      res = await send(path, init); // retry exactly once
      if (res.status === 401 && gen === generation) { // terminal: session is unusable, no further refresh
        accessToken = null;
        onSession?.(null);
      }
    }
  }
  if (!res.ok) throw await toError(res);
  return res.status === 204 ? (undefined as T) : ((await res.json()) as T);
}
