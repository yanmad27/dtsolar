// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const { RealtimeClient, RealtimeProvider, useOrgEvent, registerInvalidations, keysForEvent, defaultInvalidations, recoveryDelay, MAX_RECOVERY_ATTEMPTS, GIVE_UP_RETRY_MS } = await import('./index');

class FakeSocket {
  listeners = new Map<string, ((...a: unknown[]) => void)[]>();
  any: ((e: string, p: unknown) => void)[] = [];
  active = true;
  disconnect = vi.fn();
  connect = vi.fn();
  constructor(public url: string, public opts: { auth: (cb: (d: unknown) => void) => void }) { sockets.push(this); }
  on(e: string, f: (...a: unknown[]) => void) { (this.listeners.get(e) ?? this.listeners.set(e, []).get(e)!).push(f); return this; }
  onAny(f: (e: string, p: unknown) => void) { this.any.push(f); }
  offAny() { this.any = []; }
  removeAllListeners() { this.listeners.clear(); }
  fire(e: string, ...a: unknown[]) { this.listeners.get(e)?.forEach((f) => f(...a)); }
  serverEvent(e: string, p: unknown) { this.any.forEach((f) => f(e, p)); }
}
let sockets: FakeSocket[] = [];
const factory = ((url: string, o: unknown) => new FakeSocket(url, o as FakeSocket['opts'])) as never;
const mk = (extra = {}) => new RealtimeClient({ getToken: () => 'tok', factory, url: 'http://x', ...extra });
afterEach(() => { cleanup(); sockets = []; vi.useRealTimers(); });

describe('RealtimeClient', () => {
  it('connects once to /realtime with the token via auth callback', () => {
    const c = mk(); c.connect(); c.connect();
    expect(sockets).toHaveLength(1);
    expect(sockets[0].url).toBe('http://x/realtime');
    let sent: unknown; sockets[0].opts.auth((d: unknown) => { sent = d; });
    expect(sent).toEqual({ token: 'tok' });
    expect(JSON.stringify(sockets[0].opts)).not.toMatch(/org/i);
  });
  it('dispatches by event name and stops after unsubscribe', () => {
    const c = mk(); c.connect();
    const h = vi.fn(); const off = c.on('ticket.updated', h);
    sockets[0].serverEvent('ticket.updated', { id: '1' }); sockets[0].serverEvent('other', 1);
    expect(h).toHaveBeenCalledTimes(1); expect(h).toHaveBeenCalledWith({ id: '1' }, 'ticket.updated');
    off(); sockets[0].serverEvent('ticket.updated', {}); expect(h).toHaveBeenCalledTimes(1);
  });
  it('recovers via refresh then reconnect, with backoff, on unauthorized and on server disconnect', async () => {
    vi.useFakeTimers();
    const onUnauthorized = vi.fn().mockResolvedValue(undefined);
    const c = mk({ onUnauthorized }); c.connect(); sockets[0].active = false;
    sockets[0].fire('connect_error', new Error('unauthorized'));
    expect(onUnauthorized).not.toHaveBeenCalled(); // backoff first
    await vi.advanceTimersByTimeAsync(1000);
    expect(onUnauthorized).toHaveBeenCalledTimes(1); expect(sockets[0].connect).toHaveBeenCalledTimes(1);
    sockets[0].fire('connect');
    sockets[0].fire('disconnect', 'io server disconnect');
    await vi.advanceTimersByTimeAsync(1000);
    expect(onUnauthorized).toHaveBeenCalledTimes(2);
  });
  it('is serialized: repeated unauthorized while recovering triggers one refresh', async () => {
    vi.useFakeTimers();
    const onUnauthorized = vi.fn().mockResolvedValue(undefined);
    const c = mk({ onUnauthorized }); c.connect(); sockets[0].active = false;
    for (let i = 0; i < 5; i++) sockets[0].fire('connect_error', new Error('unauthorized'));
    await vi.advanceTimersByTimeAsync(1000);
    expect(onUnauthorized).toHaveBeenCalledTimes(1);
  });
  it('gives up after repeated rejection of a freshly refreshed token; only reset() (or a connect) restores the budget', async () => {
    vi.useFakeTimers();
    const onUnauthorized = vi.fn().mockResolvedValue(undefined); const onGiveUp = vi.fn();
    const c = mk({ onUnauthorized, onGiveUp }); c.connect(); sockets[0].active = false;
    for (let n = 1; n <= MAX_RECOVERY_ATTEMPTS; n++) {
      sockets[0].fire('connect_error', new Error('unauthorized'));
      await vi.advanceTimersByTimeAsync(30_000);
      expect(onUnauthorized).toHaveBeenCalledTimes(n);
    }
    sockets[0].fire('connect_error', new Error('unauthorized'));
    await vi.advanceTimersByTimeAsync(GIVE_UP_RETRY_MS - 1_000); // before the slow probe
    expect(onUnauthorized).toHaveBeenCalledTimes(MAX_RECOVERY_ATTEMPTS); expect(onGiveUp).toHaveBeenCalledTimes(1);
    c.reconnect(); expect(c.down).toBe(true); // reconnect() keeps the budget
    c.reset(); expect(c.down).toBe(false); sockets[1].active = false; sockets[1].fire('connect_error', new Error('unauthorized'));
    await vi.advanceTimersByTimeAsync(1000);
    expect(onUnauthorized).toHaveBeenCalledTimes(MAX_RECOVERY_ATTEMPTS + 1);
  });
  it('backs off and retries on a transient refresh failure; does not connect until it succeeds', async () => {
    vi.useFakeTimers();
    const onUnauthorized = vi.fn().mockRejectedValueOnce(new Error('503')).mockResolvedValue(undefined);
    const c = mk({ onUnauthorized }); c.connect(); sockets[0].active = false;
    sockets[0].fire('connect_error', new Error('unauthorized'));
    await vi.advanceTimersByTimeAsync(1000);
    expect(onUnauthorized).toHaveBeenCalledTimes(1); expect(sockets[0].connect).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(2000);
    expect(onUnauthorized).toHaveBeenCalledTimes(2); expect(sockets[0].connect).toHaveBeenCalledTimes(1);
  });
  it('skips refresh with no token, and does not connect when refresh ends the session', async () => {
    vi.useFakeTimers();
    let token: string | null = 't'; const onUnauthorized = vi.fn().mockImplementation(async () => { token = null; });
    const c = mk({ getToken: () => token, onUnauthorized }); c.connect(); sockets[0].active = false; token = null;
    sockets[0].fire('connect_error', new Error('unauthorized'));
    await vi.advanceTimersByTimeAsync(60_000);
    expect(onUnauthorized).not.toHaveBeenCalled();
    token = 't'; sockets[0].fire('connect_error', new Error('unauthorized'));
    await vi.advanceTimersByTimeAsync(1000);
    expect(onUnauthorized).toHaveBeenCalledTimes(1); expect(sockets[0].connect).not.toHaveBeenCalled();
  });
  it('treats a null refresh result as no new token (back off), then stops at the cap without ever logging out', async () => {
    vi.useFakeTimers();
    const onUnauthorized = vi.fn().mockResolvedValue(null); const onGiveUp = vi.fn(); const token = 'tok';
    const c = mk({ getToken: () => token, onUnauthorized, onGiveUp }); c.connect(); sockets[0].active = false;
    sockets[0].fire('connect_error', new Error('unauthorized'));
    await vi.advanceTimersByTimeAsync(GIVE_UP_RETRY_MS - 1_000); // transient retries exhaust the budget, still before the slow probe
    expect(onUnauthorized).toHaveBeenCalledTimes(MAX_RECOVERY_ATTEMPTS); expect(sockets[0].connect).not.toHaveBeenCalled();
    expect(c.down).toBe(true); expect(onGiveUp).toHaveBeenCalledTimes(1); expect(token).toBe('tok'); // session untouched
  });
  it('connect() does not open a socket without a token', () => {
    const c = mk({ getToken: () => null }); c.connect(); c.reconnect(); expect(sockets).toHaveLength(0);
  });
  it('a successful connect clears down and the budget', async () => {
    vi.useFakeTimers();
    const c = mk({ onUnauthorized: vi.fn().mockResolvedValue(undefined) }); c.connect(); sockets[0].active = false;
    sockets[0].fire('connect_error', new Error('unauthorized')); await vi.advanceTimersByTimeAsync(1000);
    sockets[0].fire('connect');
    for (let n = 0; n < MAX_RECOVERY_ATTEMPTS; n++) { sockets[0].fire('connect_error', new Error('unauthorized')); await vi.advanceTimersByTimeAsync(30_000); }
    expect(c.down).toBe(false); // budget was reset by connect, so the full cap is available again
  });
  it('after give-up it probes every GIVE_UP_RETRY_MS (refresh + reconnect) and clears down on connect', async () => {
    vi.useFakeTimers();
    const onUnauthorized = vi.fn().mockResolvedValue(undefined);
    const c = mk({ onUnauthorized }); c.connect();
    for (let n = 0; n < MAX_RECOVERY_ATTEMPTS; n++) {
      sockets[0].active = false; sockets[0].fire('connect_error', new Error('unauthorized'));
      await vi.advanceTimersByTimeAsync(30_000);
    }
    sockets[0].active = false; sockets[0].fire('connect_error', new Error('unauthorized'));
    expect(c.down).toBe(true);
    const calls = onUnauthorized.mock.calls.length; const conns = sockets[0].connect.mock.calls.length;
    await vi.advanceTimersByTimeAsync(GIVE_UP_RETRY_MS - 1);
    expect(onUnauthorized).toHaveBeenCalledTimes(calls);
    await vi.advanceTimersByTimeAsync(1);
    expect(onUnauthorized).toHaveBeenCalledTimes(calls + 1); expect(sockets[0].connect).toHaveBeenCalledTimes(conns + 1);
    sockets[0].active = false; sockets[0].fire('connect_error', new Error('unauthorized')); // probe failed: stays down, re-armed
    expect(c.down).toBe(true);
    await vi.advanceTimersByTimeAsync(GIVE_UP_RETRY_MS);
    expect(onUnauthorized).toHaveBeenCalledTimes(calls + 2);
    sockets[0].fire('connect');
    expect(c.down).toBe(false);
    await vi.advanceTimersByTimeAsync(3 * GIVE_UP_RETRY_MS);
    expect(onUnauthorized).toHaveBeenCalledTimes(calls + 2); // no more probes once connected
  });
  it('server disconnect at expiry does not refresh again when the token was already refreshed elsewhere', async () => {
    vi.useFakeTimers();
    let token = 'a';
    const onUnauthorized = vi.fn().mockResolvedValue(undefined);
    const c = mk({ onUnauthorized, getToken: () => token }); c.connect();
    sockets[0].opts.auth(() => {}); sockets[0].fire('connect');
    token = 'b'; // a REST 401 refreshed the session before the server's exp disconnect
    sockets[0].active = false; sockets[0].fire('disconnect', 'io server disconnect');
    await vi.advanceTimersByTimeAsync(1000);
    expect(onUnauthorized).not.toHaveBeenCalled();
    expect(sockets[0].connect).toHaveBeenCalledTimes(1);
    sockets[0].opts.auth(() => {}); sockets[0].fire('connect');
    sockets[0].active = false; sockets[0].fire('disconnect', 'io server disconnect'); // genuinely expired token: refresh is legitimate
    await vi.advanceTimersByTimeAsync(1000);
    expect(onUnauthorized).toHaveBeenCalledTimes(1);
  });
  it('keeps probing when a probe ends in a non-unauthorized connect_error (e.g. a gateway error)', async () => {
    vi.useFakeTimers();
    const onUnauthorized = vi.fn().mockResolvedValue(undefined);
    const c = mk({ onUnauthorized }); c.connect();
    for (let n = 0; n <= MAX_RECOVERY_ATTEMPTS; n++) {
      sockets[0].active = false; sockets[0].fire('connect_error', new Error('unauthorized'));
      await vi.advanceTimersByTimeAsync(30_000);
    }
    expect(c.down).toBe(true);
    await vi.advanceTimersByTimeAsync(GIVE_UP_RETRY_MS); // probe 1
    const calls = onUnauthorized.mock.calls.length;
    sockets[0].fire('connect_error', new Error('websocket error')); // gateway error, not auth
    await vi.advanceTimersByTimeAsync(GIVE_UP_RETRY_MS);
    expect(onUnauthorized).toHaveBeenCalledTimes(calls + 1); // probe 2 still fires
    expect(c.down).toBe(true);
  });
  it('recoveryDelay grows exponentially with jitter, capped at 30s', () => {
    expect(recoveryDelay(1, () => 1)).toBe(1000); expect(recoveryDelay(1, () => 0)).toBe(500);
    expect(recoveryDelay(3, () => 1)).toBe(4000); expect(recoveryDelay(10, () => 1)).toBe(30_000);
  });
  it('reconnect() replaces the socket and disconnect() cleans up', () => {
    const c = mk(); c.connect(); const first = sockets[0];
    c.reconnect();
    expect(first.disconnect).toHaveBeenCalled(); expect(sockets).toHaveLength(2);
    c.disconnect(); expect(sockets[1].disconnect).toHaveBeenCalled();
  });
});

describe('RealtimeProvider', () => {
  const wrap = (client: InstanceType<typeof RealtimeClient>, qc: QueryClient, ui: ReactNode, p: { enabled?: boolean; sessionKey?: unknown; inv?: Record<string, string[][]> } = {}) => (
    <QueryClientProvider client={qc}><RealtimeProvider client={client} enabled={p.enabled ?? true} sessionKey={p.sessionKey} invalidations={p.inv}>{ui}</RealtimeProvider></QueryClientProvider>
  );
  it('keeps one connection, reconnects when the session key changes (e.g. another user), disconnects on logout', () => {
    const c = mk(); const qc = new QueryClient();
    const r = render(wrap(c, qc, null, { sessionKey: 1 }));
    expect(sockets).toHaveLength(1);
    r.rerender(wrap(c, qc, null, { sessionKey: 1 })); expect(sockets).toHaveLength(1);
    r.rerender(wrap(c, qc, null, { sessionKey: 2 })); // refresh → new key
    expect(sockets).toHaveLength(2); expect(sockets[0].disconnect).toHaveBeenCalled(); expect(sockets[1].disconnect).not.toHaveBeenCalled();
    r.rerender(wrap(c, qc, null, { enabled: false, sessionKey: 2 }));
    expect(sockets[1].disconnect).toHaveBeenCalled(); expect(sockets).toHaveLength(2);
  });
  it('keeps the budget across a token refresh (the session key is the user, not the token): recovery still stops', async () => {
    vi.useFakeTimers();
    const onUnauthorized = vi.fn().mockResolvedValue(undefined);
    const c = mk({ onUnauthorized });
    render(wrap(c, new QueryClient(), null, { sessionKey: 7 }));
    for (let n = 0; n < MAX_RECOVERY_ATTEMPTS + 1; n++) {
      const s = sockets[sockets.length - 1]; s.active = false;
      act(() => s.fire('connect_error', new Error('unauthorized')));
      await act(async () => { await vi.advanceTimersByTimeAsync(30_000); });
    }
    expect(onUnauthorized).toHaveBeenCalledTimes(MAX_RECOVERY_ATTEMPTS);
    expect(c.down).toBe(true);
  });
  it('a sessionKey change while enabled resets give-up: the new user does not inherit it', async () => {
    vi.useFakeTimers();
    const c = mk({ onUnauthorized: vi.fn().mockResolvedValue(undefined) });
    const qc = new QueryClient();
    const r = render(wrap(c, qc, null, { sessionKey: 1 }));
    for (let n = 0; n < MAX_RECOVERY_ATTEMPTS + 1; n++) {
      const s = sockets[sockets.length - 1]; s.active = false;
      act(() => s.fire('connect_error', new Error('unauthorized')));
      await act(async () => { await vi.advanceTimersByTimeAsync(30_000); });
    }
    expect(c.down).toBe(true);
    r.rerender(wrap(c, qc, null, { sessionKey: 2 }));
    expect(c.down).toBe(false);
  });
  it('no probe runs after the session is disabled following give-up', async () => {
    vi.useFakeTimers();
    const onUnauthorized = vi.fn().mockResolvedValue(undefined);
    const c = mk({ onUnauthorized }); const qc = new QueryClient();
    const r = render(wrap(c, qc, null, { sessionKey: 1 }));
    for (let n = 0; n < MAX_RECOVERY_ATTEMPTS + 1; n++) {
      const s = sockets[sockets.length - 1]; s.active = false;
      act(() => s.fire('connect_error', new Error('unauthorized')));
      await act(async () => { await vi.advanceTimersByTimeAsync(30_000); });
    }
    expect(c.down).toBe(true);
    const calls = onUnauthorized.mock.calls.length; const count = sockets.length; const conns = sockets[count - 1].connect.mock.calls.length;
    r.rerender(wrap(c, qc, null, { enabled: false, sessionKey: 1 }));
    await act(async () => { await vi.advanceTimersByTimeAsync(3 * GIVE_UP_RETRY_MS); });
    expect(onUnauthorized).toHaveBeenCalledTimes(calls);
    expect(sockets).toHaveLength(count); expect(sockets[count - 1].connect).toHaveBeenCalledTimes(conns);
  });
  it('does not connect while disabled', () => {
    render(wrap(mk(), new QueryClient(), null, { enabled: false })); expect(sockets).toHaveLength(0);
  });
  it('useOrgEvent calls the latest handler (changed between renders), not after unmount; events invalidate mapped queries', () => {
    const c = mk(); const qc = new QueryClient(); const spy = vi.spyOn(qc, 'invalidateQueries');
    const calls: string[] = [];
    let setTag: (t: string) => void = () => {};
    const Comp = () => { const [tag, set] = useState('first'); setTag = set; useOrgEvent('ticket.updated', () => calls.push(tag)); return null; };
    const r = render(wrap(c, qc, <Comp />, { inv: { 'ticket.updated': [['custom']] } }));
    act(() => sockets[0].serverEvent('ticket.updated', { id: '9' }));
    act(() => setTag('second'));
    act(() => sockets[0].serverEvent('ticket.updated', { id: '9' }));
    expect(calls).toEqual(['first', 'second']);
    const keys = spy.mock.calls.map((x) => (x[0] as { queryKey: unknown[] }).queryKey[0]);
    expect(keys).toEqual(expect.arrayContaining(['tickets', 'ticket', 'ticket-summary', 'custom']));
    r.unmount(); calls.length = 0;
    sockets[0].serverEvent('ticket.updated', {}); expect(calls).toEqual([]);
  });
});

describe('invalidation registry', () => {
  it('maps alert.updated and supports feature registration', () => {
    expect(keysForEvent('alert.updated').map((k) => k[0])).toContain('alerts');
    const off = registerInvalidations({ 'x.y': [['z']] });
    expect(keysForEvent('x.y')).toEqual([['z']]); off(); expect(keysForEvent('x.y')).toEqual([]);
  });
  it('ignores inherited keys like constructor / __proto__', () => {
    expect(keysForEvent('constructor')).toEqual([]); expect(keysForEvent('__proto__')).toEqual([]); expect(keysForEvent('toString')).toEqual([]);
    const off = registerInvalidations({ 'a.b': [['k']] }); expect(keysForEvent('hasOwnProperty')).toEqual([]); off();
  });
  it('every non-reserved mapped query root exists in lib/api/hooks.ts', () => {
    const hooks = readFileSync(join(process.cwd(), 'src/lib/api/hooks.ts'), 'utf8');
    const reserved = new Set(['tickets', 'ticket', 'ticket-summary']); // ticket hooks land with D6a/D6b; roots are the documented contract
    const roots = new Set(Object.values(defaultInvalidations).flat().map((k) => String(k[0])));
    for (const r of roots) if (!reserved.has(r)) expect(hooks).toMatch(new RegExp(`queryKey: \\['${r}'`));
  });
});
