import { afterEach, describe, expect, it, vi } from 'vitest';
import { api, bumpGeneration, getAccessToken, refreshSession, setAccessToken, subscribeSession } from './client';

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

  it('discards a stale refresh (401 or 200) that settles after login/logout', async () => {
    for (const status of [401, 200]) {
      let release!: () => void;
      const gate = new Promise<void>((r) => { release = r; });
      const events: unknown[] = [];
      subscribeSession((r) => events.push(r));
      vi.stubGlobal('fetch', vi.fn(async () => {
        await gate;
        return status === 200 ? json(200, { accessToken: 'stale', expiresIn: 900, user: {} }) : json(401, {});
      }));
      const p = refreshSession();
      bumpGeneration(); // login or logout happens while restore is in flight
      setAccessToken('fresh');
      release();
      expect(await p).toBeNull();
      expect(getAccessToken()).toBe('fresh');
      expect(events).toHaveLength(0);
      subscribeSession(null);
    }
  });

  it('clears the session when the retried request is still 401, without refreshing again', async () => {
    setAccessToken('old');
    const events: unknown[] = [];
    subscribeSession((r) => events.push(r));
    const fetchMock = vi.fn(async (url: string) =>
      url.endsWith('/auth/refresh') ? json(200, { accessToken: 'new', expiresIn: 900, user: {} }) : json(401, { message: 'no' }));
    vi.stubGlobal('fetch', fetchMock);
    await expect(api('/dashboard')).rejects.toThrow('no');
    expect(fetchMock.mock.calls.filter((c) => String(c[0]).endsWith('/auth/refresh'))).toHaveLength(1);
    expect(getAccessToken()).toBeNull();
    expect(events.at(-1)).toBeNull();
    subscribeSession(null);
  });

  it('does not clear a newer session when an old request retry returns 401', async () => {
    setAccessToken('old');
    const events: unknown[] = [];
    subscribeSession((r) => events.push(r));
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    let retried = false;
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (url.endsWith('/auth/refresh')) return json(200, { accessToken: 'mid', expiresIn: 900, user: {} });
      if (retried) { await gate; return json(401, { message: 'no' }); }
      retried = true;
      return json(401, { message: 'first' });
    }));
    const p = api('/dashboard').catch((e: Error) => e.message);
    await vi.waitFor(() => expect(retried).toBe(true));
    await new Promise((r) => setTimeout(r, 0));
    bumpGeneration(); // user logs in while the old retry is pending
    setAccessToken('new-session');
    events.length = 0;
    release();
    expect(await p).toBe('no');
    expect(getAccessToken()).toBe('new-session');
    expect(events).toHaveLength(0);
    subscribeSession(null);
  });
});
