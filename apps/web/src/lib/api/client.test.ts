import { afterEach, describe, expect, it, vi } from 'vitest';
import { api, bumpGeneration, withSession, getAccessToken, refreshSession, setAccessToken, subscribeSession } from './client';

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

describe('session guards for 401 replay', () => {
  afterEach(() => { vi.unstubAllGlobals(); setAccessToken(null); subscribeSession(null); });

  it('a login/logout while the first response is in flight → no refresh, no replay, session untouched (api and withSession)', async () => {
    for (const via of ['api', 'withSession'] as const) {
      setAccessToken('A');
      let deliver!: () => void;
      const gate = new Promise<void>((r) => { deliver = r; });
      const f = vi.fn(async (url: string) => { if (url.endsWith('/auth/refresh')) return json(200, { accessToken: 'X', expiresIn: 900, user: {} }); await gate; return json(401, { message: 'x' }); });
      vi.stubGlobal('fetch', f);
      const onSession = vi.fn();
      subscribeSession(onSession);
      const p = via === 'api'
        ? api('/dashboard').then(() => 'ok', (e: { status: number }) => e.status)
        : withSession(() => fetch('/x'), (r) => r.status).then((r) => r.status);
      bumpGeneration(); setAccessToken('B'); // logout/login happened meanwhile
      deliver();
      expect(await p).toBe(401);
      expect(f.mock.calls.filter((c) => String(c[0]).endsWith('/auth/refresh'))).toHaveLength(0);
      expect(f.mock.calls).toHaveLength(1);
      expect(getAccessToken()).toBe('B');
      expect(onSession).not.toHaveBeenCalled();
    }
  });

  it('a logout between the refresh and the replay → no replay', async () => {
    setAccessToken('A');
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    const f = vi.fn(async (url: string) => {
      if (url.endsWith('/auth/refresh')) { await gate; return json(200, { accessToken: 'N', expiresIn: 900, user: {} }); }
      return json(401, { message: 'x' });
    });
    vi.stubGlobal('fetch', f);
    const p = withSession(() => fetch('/x'), (r) => r.status);
    await vi.waitFor(() => expect(f.mock.calls.some((c) => String(c[0]).endsWith('/auth/refresh'))).toBe(true));
    bumpGeneration();
    release();
    expect((await p).status).toBe(401);
    expect(f.mock.calls.filter((c) => c[0] === '/x')).toHaveLength(1);
  });

  it('staggered 401s with the same old token → exactly one refresh; the late one reuses the new token', async () => {
    setAccessToken('A');
    const gates: (() => void)[] = [];
    const calls: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
      const auth = new Headers(init?.headers).get('Authorization');
      calls.push(`${url} ${auth ?? '-'}`);
      if (url.endsWith('/auth/refresh')) return json(200, { accessToken: 'B', expiresIn: 900, user: {} });
      if (auth === 'Bearer A') await new Promise<void>((r) => gates.push(r));
      return auth === 'Bearer B' ? json(200, { ok: true }) : json(401, { message: 'x' });
    }));
    const first = api('/one');
    const second = api('/two');
    await vi.waitFor(() => expect(gates).toHaveLength(2));
    gates[0](); // first 401 → refresh → token B
    expect(await first).toEqual({ ok: true });
    expect(getAccessToken()).toBe('B');
    gates[1](); // second 401 arrives after the refresh finished, it carried A
    expect(await second).toEqual({ ok: true });
    expect(calls.filter((c) => c.includes('/auth/refresh'))).toHaveLength(1);
    expect(calls.filter((c) => c.endsWith('Bearer B'))).toHaveLength(2);
  });
});

describe('cross-tab refresh serialization (Web Locks)', () => {
  afterEach(() => { vi.unstubAllGlobals(); setAccessToken(null); bumpGeneration(); });

  it('runs refreshes from two tabs one at a time so each presents the cookie the previous one received', async () => {
    // Minimal Web Locks: one holder at a time per name, queued FIFO.
    let tail: Promise<unknown> = Promise.resolve();
    vi.stubGlobal('navigator', { locks: { request: (_n: string, cb: () => Promise<unknown>) => { const r = tail.then(cb); tail = r.catch(() => undefined); return r; } } });
    let cookie = 'c0';
    let inFlight = 0, maxInFlight = 0;
    vi.stubGlobal('fetch', vi.fn(async () => {
      inFlight++; maxInFlight = Math.max(maxInFlight, inFlight);
      const presented = cookie;
      await new Promise((r) => setTimeout(r, 5));
      inFlight--;
      if (presented !== cookie) return json(401, {}); // replay of a rotated token
      cookie = `c${Number(cookie.slice(1)) + 1}`;
      return json(200, { accessToken: 'ok', expiresIn: 900, user: {} });
    }));
    // Two tabs = two module instances; simulate by clearing the in-module single-flight between calls.
    const first = refreshSession();
    bumpGeneration(); // drops the shared promise, as a second tab (own module state) would not see it
    const second = refreshSession();
    const [a, b] = await Promise.all([first, second]);
    expect(maxInFlight).toBe(1);
    expect(cookie).toBe('c2');
    expect(a === null || b === null).toBe(true); // `first` is stale after bumpGeneration, `second` applied
    expect(getAccessToken()).toBe('ok');
  });
});

describe('refresh failure classification', () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); setAccessToken(null); bumpGeneration(); subscribeSession(null); });
  const res = (status: number, headers: Record<string, string> = {}) => new Response('{}', { status, headers });

  it('401 from /auth/refresh ends the session without retrying', async () => {
    const events: unknown[][] = [];
    subscribeSession((...a) => events.push(a));
    const f = vi.fn(async () => res(401));
    vi.stubGlobal('fetch', f);
    expect(await refreshSession()).toBeNull();
    expect(f).toHaveBeenCalledTimes(1);
    expect(events).toEqual([[null]]);
  });

  it.each([429, 503])('%i is transient: retried once (Retry-After honoured), session kept, not reported as logged out', async (status) => {
    setAccessToken('keep');
    const events: unknown[][] = [];
    subscribeSession((...a) => events.push(a));
    const f = vi.fn(async () => res(status, { 'Retry-After': '0' }));
    vi.stubGlobal('fetch', f);
    expect(await refreshSession()).toBeNull();
    expect(f).toHaveBeenCalledTimes(2);
    expect(getAccessToken()).toBe('keep');
    expect(events).toEqual([[null, true]]);
  });

  it('a network error then success recovers on the single retry', async () => {
    vi.useFakeTimers();
    let n = 0;
    vi.stubGlobal('fetch', vi.fn(async () => { if (n++ === 0) throw new TypeError('network'); return json(200, { accessToken: 'ok', expiresIn: 900, user: {} }); }));
    const p = refreshSession();
    await vi.advanceTimersByTimeAsync(1000);
    expect(await p).not.toBeNull();
    expect(getAccessToken()).toBe('ok');
  });

  it('does not retry when Retry-After is longer than the cap', async () => {
    const f = vi.fn(async () => res(429, { 'Retry-After': '60' }));
    vi.stubGlobal('fetch', f);
    await refreshSession();
    expect(f).toHaveBeenCalledTimes(1);
  });
});

describe('refresh robustness', () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); setAccessToken(null); bumpGeneration(); subscribeSession(null); });

  it('403 ends the session without retrying', async () => {
    const events: unknown[][] = [];
    subscribeSession((...a) => events.push(a));
    const f = vi.fn(async () => new Response('{}', { status: 403 }));
    vi.stubGlobal('fetch', f);
    expect(await refreshSession()).toBeNull();
    expect(f).toHaveBeenCalledTimes(1);
    expect(events).toEqual([[null]]);
  });

  it.each([
    ['malformed JSON', () => new Response('{not json', { status: 200 })],
    ['missing access token', () => new Response('{"user":{}}', { status: 200 })],
    ['rejected body read', () => ({ ok: true, status: 200, headers: new Headers(), json: async () => { throw new TypeError('body'); } }) as unknown as Response],
  ])('200 with %s is transient, not a logout', async (_n, mk) => {
    setAccessToken('keep');
    vi.useFakeTimers();
    const events: unknown[][] = [];
    subscribeSession((...a) => events.push(a));
    vi.stubGlobal('fetch', vi.fn(async () => mk()));
    const p = refreshSession();
    await vi.advanceTimersByTimeAsync(1000);
    expect(await p).toBeNull();
    expect(getAccessToken()).toBe('keep');
    expect(events).toEqual([[null, true]]);
  });

  it('a stalled request times out (transient) and releases the cross-tab lock for the next refresh', async () => {
    vi.useFakeTimers();
    let tail: Promise<unknown> = Promise.resolve();
    vi.stubGlobal('navigator', { locks: { request: (_n: string, cb: () => Promise<unknown>) => { const r = tail.then(cb); tail = r.catch(() => undefined); return r; } } });
    let calls = 0;
    const events: unknown[][] = [];
    subscribeSession((...a) => events.push(a));
    vi.stubGlobal('fetch', vi.fn((_u: string, init: RequestInit) => {
      if (++calls <= 2) return new Promise<Response>((_res, rej) => init.signal!.addEventListener('abort', () => rej(new DOMException('aborted', 'AbortError')))); // stalls until aborted
      return Promise.resolve(json(200, { accessToken: 'ok', expiresIn: 900, user: {} }));
    }));
    const first = refreshSession();
    await vi.advanceTimersByTimeAsync(10_000); // attempt 1 aborted
    await vi.advanceTimersByTimeAsync(1_000);  // retry delay
    await vi.advanceTimersByTimeAsync(10_000); // attempt 2 aborted
    expect(await first).toBeNull();
    expect(events).toEqual([[null, true]]);
    expect(await refreshSession()).not.toBeNull(); // lock free: next refresh proceeds
    expect(getAccessToken()).toBe('ok');
  });
});
