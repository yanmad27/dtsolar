import { afterEach, describe, expect, it, vi } from 'vitest';
import { api, getAccessToken, setAccessToken } from './client';

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

describe('api client refresh-on-401', () => {
  afterEach(() => { vi.unstubAllGlobals(); setAccessToken(null); });

  it('single-flights one refresh for concurrent 401s, then retries once with the new token', async () => {
    setAccessToken('old');
    const calls: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
      const auth = new Headers(init.headers).get('Authorization');
      calls.push(`${url} ${auth ?? '-'}`);
      if (url.endsWith('/auth/refresh')) return json(200, { accessToken: 'new', expiresIn: 900, user: {} });
      return auth === 'Bearer new' ? json(200, { ok: true }) : json(401, { statusCode: 401, error: 'Unauthorized', message: 'x' });
    }));
    const [a, b] = await Promise.all([api('/dashboard'), api('/dashboard')]);
    expect(a).toEqual({ ok: true });
    expect(b).toEqual({ ok: true });
    expect(calls.filter((c) => c.includes('/auth/refresh'))).toHaveLength(1);
    expect(getAccessToken()).toBe('new');
  });

  it('gives up when refresh fails', async () => {
    setAccessToken('old');
    vi.stubGlobal('fetch', vi.fn(async () => json(401, { statusCode: 401, error: 'Unauthorized', message: 'het han' })));
    await expect(api('/dashboard')).rejects.toThrow('het han');
    expect(getAccessToken()).toBeNull();
  });
});
