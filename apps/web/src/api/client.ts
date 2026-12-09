const KEY = 'helio.token';
const store = () => (typeof localStorage?.getItem === 'function' ? localStorage : null);
export const getToken = () => store()?.getItem(KEY) ?? null;
export const setToken = (t: string | null) => (t ? store()?.setItem(KEY, t) : store()?.removeItem(KEY));

export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = getToken();
  const res = await fetch(`/api${path}`, {
    ...init,
    headers: {
      ...(init.body ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...init.headers,
    },
  });
  if (res.status === 401 && path !== '/auth/login') setToken(null);
  if (!res.ok) throw new Error(((await res.json().catch(() => ({}))) as { error?: string }).error ?? res.statusText);
  return res.json() as Promise<T>;
}
