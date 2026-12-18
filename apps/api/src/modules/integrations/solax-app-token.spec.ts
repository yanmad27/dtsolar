import { Logger } from '@nestjs/common';
import { solaxPull } from './solax-api';
import { SolaxAppTokenStore, type TokenKv } from './solax-app-token.cache';

// Fake identifiers only.
const PLANT = '1234567890123456789';
const KEY_HEX = 'ab'.repeat(32);
const cfg = { region: 'eu', businessType: '1' };
const sn = 'TESTSN0000000001';
const device = { deviceSn: sn, plantId: PLANT, onlineStatus: 1, deviceModelName: 'X1-Test' };
const live = { deviceStatus: 102, dataTime: '2026-01-02T04:15:00.000+00:00', deviceSn: sn, acPower1: 1234, dailyYield: 1, totalYield: 2 };

class FakeKv implements TokenKv {
  data = new Map<string, string>(); down = false;
  private chk() { if (this.down) throw new Error('redis down'); }
  async get(k: string) { this.chk(); return this.data.get(k) ?? null; }
  async set(k: string, v: string) { this.chk(); this.data.set(k, v); }
  async setNx(k: string, v: string) { this.chk(); if (this.data.has(k)) return false; this.data.set(k, v); return true; }
  async delIfEquals(k: string, v: string) { this.chk(); if (this.data.get(k) === v) this.data.delete(k); }
}

let kv: FakeKv; let store: SolaxAppTokenStore;
let mints: string[]; let rejected: Set<string>; let seenBearers: string[]; let mintBody: URLSearchParams[];
const ok = (body: unknown) => ({ ok: true, headers: new Headers(), text: async () => JSON.stringify(body) });
beforeEach(() => {
  kv = new FakeKv(); store = new SolaxAppTokenStore(kv, 'test', KEY_HEX);
  mints = []; rejected = new Set(); seenBearers = []; mintBody = [];
  global.fetch = jest.fn(async (u: string, init: RequestInit) => {
    const url = new URL(u);
    if (url.pathname === '/openapi/auth/oauth/token') {
      await new Promise((r) => setTimeout(r, 5)); // widen the race window
      const t = `SECRET-APP-TOKEN-${mints.length + 1}`; mints.push(t); mintBody.push(new URLSearchParams(String(init.body)));
      return ok({ code: 0, result: { access_token: t, expires_in: 2591999 } });
    }
    const bearer = String((init.headers as Record<string, string>).Authorization).replace('bearer ', ''); seenBearers.push(bearer);
    if (rejected.has(bearer)) return ok({ code: 10402 });
    return ok(url.pathname.endsWith('page_device_info') ? { code: 10000, result: { pages: 1, records: [device] } } : { code: 10000, result: [live] });
  }) as never;
});
afterEach(() => jest.restoreAllMocks());

const pull = (clientId: string, persisted: Record<string, string>[] = [], over: Record<string, string> = {}, tokens: ReturnType<SolaxAppTokenStore['source']> | null = store.source(clientId, 'eu')) =>
  solaxPull(PLANT, cfg, { clientId, clientSecret: 'secret-test', ...over }, async (p) => { persisted.push(p); }, { pauseMs: 0, tokens: tokens ?? undefined });

describe('shared SolaX app token', () => {
  it('two connections of the same app mint exactly once and persist no per-connection token', async () => {
    const p1: Record<string, string>[] = []; const p2: Record<string, string>[] = [];
    await pull('app-a', p1); await pull('app-a', p2);
    expect(mints).toHaveLength(1);
    expect(new Set(seenBearers)).toEqual(new Set([mints[0]]));
    expect([...p1, ...p2]).toEqual([]);
  });

  it('concurrent syncs single-flight into one mint', async () => {
    await Promise.all([pull('app-a'), pull('app-a'), pull('app-a'), pull('app-a')]);
    expect(mints).toHaveLength(1);
    expect([...kv.data.keys()].filter((k) => k.endsWith(':lock'))).toEqual([]); // lock released
  });

  it('a 10402 on the cached token re-mints once (CAS); a second connection holding the replaced token does not mint again', async () => {
    await pull('app-a'); // caches T1
    rejected.add(mints[0]);
    await pull('app-a'); // A: 10402 with T1 -> CAS re-mint T2 -> ok
    expect(mints).toHaveLength(2);
    // B read T1 earlier and fails with it now: the cache already holds T2, so no new mint.
    const src = store.source('app-a', 'eu')!;
    const got = await src.replace(mints[0], async () => { throw new Error('must not mint'); }, Date.now);
    expect(got).toBe(mints[1]);
    expect(mints).toHaveLength(2);
  });

  it('concurrent connections failing with the same stale token cause one re-mint', async () => {
    await pull('app-a'); rejected.add(mints[0]);
    await Promise.all([pull('app-a'), pull('app-a'), pull('app-a')]);
    expect(mints).toHaveLength(2);
  });

  it('a token still rejected after the retry fails (no endless re-mint)', async () => {
    await pull('app-a'); rejected.add(mints[0]);
    const origFetch = global.fetch;
    global.fetch = jest.fn(async (u: string, init: RequestInit) => new URL(u).pathname.endsWith('token') ? origFetch(u, init) : ok({ code: 10402 })) as never;
    await expect(pull('app-a')).rejects.toThrow();
    expect(mints).toHaveLength(2);
  });

  it('Redis down falls back to the per-connection token and still syncs', async () => {
    kv.down = true;
    const persisted: Record<string, string>[] = [];
    const out = await pull('app-a', persisted);
    expect(out).toHaveLength(1);
    expect(mints).toHaveLength(1);
    expect(persisted[0]).toMatchObject({ appAccessToken: mints[0] });
  });

  it('no shared store (no encryption key) keeps today\'s per-connection behaviour', async () => {
    const persisted: Record<string, string>[] = [];
    await pull('app-a', persisted, {}, null);
    expect(persisted[0]).toMatchObject({ appAccessToken: mints[0] });
  });

  it('different clientId or region use separate keys', async () => {
    await pull('app-a'); await pull('app-b');
    expect(mints).toHaveLength(2);
    expect(new Set([...kv.data.keys()]).size).toBe(2);
    expect(store.source('app-a', 'eu')).toBeDefined();
    await store.source('app-a', 'cn')!.obtain(async () => ({ accessToken: 'x', expiresAt: new Date(Date.now() + 9 * 86_400_000).toISOString() }), Date.now);
    expect(kv.data.size).toBe(3);
  });

  it('stores the token encrypted and never logs it', async () => {
    const spies = (['log', 'warn', 'error', 'debug'] as const).map((m) => jest.spyOn(Logger.prototype, m).mockImplementation());
    kv.down = false; await pull('app-a'); kv.down = true; await pull('app-b');
    const stored = [...kv.data.values()].join('|');
    expect(stored).not.toContain('SECRET-APP-TOKEN'); expect(stored).not.toContain('secret-test');
    const logged = JSON.stringify(spies.flatMap((s) => s.mock.calls));
    expect(logged).not.toContain('SECRET-APP-TOKEN'); expect(logged).not.toContain('secret-test');
  });
});
