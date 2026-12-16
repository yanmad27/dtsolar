import { Logger } from '@nestjs/common';
import type { AppEnv } from '../../config/env';
import { CredentialVault } from './credential-vault';
import { parseSolaxRedirectUri } from '../../config/env';
import { SolaxOauthService } from './solax-oauth.service';

const store = new Map<string, string>();
const setCalls: unknown[][] = [];
jest.mock('ioredis', () => jest.fn().mockImplementation(() => ({
  on: jest.fn(), connect: jest.fn().mockResolvedValue(undefined), quit: jest.fn().mockResolvedValue('OK'), disconnect: jest.fn(),
  set: jest.fn(async (...a: unknown[]) => { setCalls.push(a); store.set(a[0] as string, a[1] as string); return 'OK'; }),
  getdel: jest.fn(async (k: string) => { const v = store.get(k) ?? null; store.delete(k); return v; }),
})));
jest.mock('../../database/lock-owned', () => ({ lockOwned: jest.fn(async () => ({ enabled: true, leaseId: null, lockedUntil: null })) }));

const KEY = 'a'.repeat(64);
const CODE = 'AUTHCODE-SECRET-123';
const redirectUri = 'https://energy-ai.dtsolar.vn/api/v1/integrations/solax/oauth/callback';
const env = { redis: { host: 'x', port: 1 }, queuePrefix: 'test', integrationsKey: KEY, solaxRedirectUri: redirectUri } as unknown as AppEnv;
const vault = new CredentialVault(env as never);
const user = { organizationId: '1', userId: '9', siteId: undefined } as never;

describe('SolaxOauthService', () => {
  let sealed: string;
  let updates: Record<string, unknown>[];
  let fetchMock: jest.Mock;
  let svc: SolaxOauthService;
  let owned: jest.Mock;
  let logged: string[];
  let userRow: Record<string, unknown> | null;
  let lock: jest.Mock;
  let orgRow: Record<string, unknown>;

  const sealCreds = (v: Record<string, string>) => vault.seal(v, '1', '5');
  const conn = (over: Record<string, unknown> = {}) => ({ id: '7', siteId: '5', vendor: 'solax', mode: 'native', enabled: true, config: { region: 'eu' }, encryptedCredentials: sealed, ...over });
  const tokenOk = () => fetchMock.mockResolvedValue({ ok: true, headers: new Headers(), text: async () => JSON.stringify({ code: 0, result: { access_token: 'AT-1', refresh_token: 'RT-1', expires_in: 86399 } }) });
  const stateFrom = async () => new URL((await svc.authorize(user, '7')).authorizeUrl).searchParams.get('state')!;

  beforeEach(() => {
    userRow = { isActive: true, role: { permissions: ['sites:write'] } }; store.clear(); setCalls.length = 0; updates = []; logged = [];
    sealed = sealCreds({ clientId: 'cid', clientSecret: 'csecret' }); orgRow = { isDemo: false, allowRealConnections: false };
    owned = jest.fn(async (org: string) => { if (org !== '1') throw Object.assign(new Error('nf'), { status: 404 }); return conn(); });
    const ds = { getRepository: () => ({ findOne: async () => userRow, findOneBy: async () => orgRow }), transaction: async (cb: (m: unknown) => unknown) => cb({
      getRepository: () => ({ findOneBy: async () => orgRow, createQueryBuilder: () => { const q: Record<string, unknown> = {}; q.addSelect = () => q; q.where = () => q; q.getOne = async () => ({ encryptedCredentials: sealed }); return q; } }),
      update: async (_e: unknown, _w: unknown, set: Record<string, unknown>) => { updates.push(set); if (set.encryptedCredentials) sealed = set.encryptedCredentials as string; },
    }) };
    svc = new SolaxOauthService(env, ds as never, vault, { owned } as never);
    lock = jest.requireMock('../../database/lock-owned').lockOwned; lock.mockImplementation(async () => ({ enabled: true, leaseId: null, lockedUntil: null }));
    fetchMock = jest.fn(); global.fetch = fetchMock as never;
    for (const m of ['log', 'warn', 'error', 'debug', 'verbose'] as const) jest.spyOn(Logger.prototype, m).mockImplementation((...a: unknown[]) => { logged.push(JSON.stringify(a)); });
  });
  afterEach(() => jest.restoreAllMocks());

  it.each(['__proto__', 'constructor', 'toString', 'xx'])('authorize with region %s → 400 and no Redis key written', async (region) => {
    owned.mockResolvedValueOnce(conn({ config: { region } }));
    await expect(svc.authorize(user, '7')).rejects.toMatchObject({ status: 400 });
    expect(setCalls).toHaveLength(0);
  });
  it('authorize rejects a disabled connection with 400 and writes nothing', async () => {
    owned.mockResolvedValueOnce(conn({ enabled: false }));
    await expect(svc.authorize(user, '7')).rejects.toMatchObject({ status: 400 });
    expect(setCalls).toHaveLength(0);
  });
  it('cn and in regions map to their own hosts', async () => {
    owned.mockResolvedValueOnce(conn({ config: { region: 'cn' } }));
    expect((await svc.authorize(user, '7')).authorizeUrl).toMatch(/^https:\/\/openapi-cn\.solaxcloud\.com\//);
  });

  it.each([
    ['user missing', () => { userRow = null; }],
    ['user inactive', () => { userRow = { isActive: false, role: { permissions: ['sites:write'] } }; }],
    ['role without site:write', () => { userRow = { isActive: true, role: { permissions: ['sites:read'] } }; }],
    ['role gone', () => { userRow = { isActive: true, role: undefined }; }],
  ])('callback re-checks the starting user (%s) → invalid_state, no exchange, state consumed', async (_n, mutate) => {
    tokenOk();
    const state = await stateFrom();
    mutate();
    expect(await svc.callback(CODE, state)).toBe('/settings?solax=error&reason=invalid_state');
    expect(fetchMock).not.toHaveBeenCalled();
    expect(store.size).toBe(0);
  });

  it('an active sync lease → connection_busy before any token call', async () => {
    tokenOk();
    const state = await stateFrom();
    owned.mockResolvedValueOnce(conn({ leaseId: 'l', lockedUntil: new Date(Date.now() + 60_000) }));
    expect(await svc.callback(CODE, state)).toBe('/settings?solax=error&reason=connection_busy');
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it('a lease taken during the exchange is still refused by the in-lock re-check', async () => {
    tokenOk();
    const state = await stateFrom();
    const before = sealed;
    lock.mockResolvedValue({ enabled: true, leaseId: 'l', lockedUntil: new Date(Date.now() + 60_000) });
    expect(await svc.callback(CODE, state)).toBe('/settings?solax=error&reason=connection_busy');
    expect(sealed).toBe(before);
  });

  it('denied / SolaX error redirect → reason denied, state consumed (no replay), no token call', async () => {
    const state = await stateFrom();
    expect(await svc.callback(undefined, state, true)).toBe('/settings?solax=error&reason=denied');
    expect(store.size).toBe(0);
    tokenOk();
    expect(await svc.callback(CODE, state)).toBe('/settings?solax=error&reason=invalid_state');
    expect(fetchMock).not.toHaveBeenCalled();
    expect(await svc.callback(undefined, 'bad', true)).toBe('/settings?solax=error&reason=invalid_state');
  });


  it.each([
    ['missing code', undefined, 'x'.repeat(43)],
    ['missing state', CODE, undefined],
    ['over-long code', 'c'.repeat(513), 'x'.repeat(43)],
    ['over-long state', CODE, 's'.repeat(513)],
  ])('%s → error redirect, no Redis read, no token call', async (_n, code, state) => {
    const to = await svc.callback(code, state);
    expect(to).toBe('/settings?solax=error&reason=invalid_request');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('unknown or expired state → no token call, error redirect', async () => {
    expect(await svc.callback(CODE, 'x'.repeat(43))).toBe('/settings?solax=error&reason=invalid_state');
    const s = await stateFrom(); store.clear(); // TTL expiry == key gone
    expect(await svc.callback(CODE, s)).toBe('/settings?solax=error&reason=invalid_state');
    expect(await svc.callback(CODE, 'bad state!')).toBe('/settings?solax=error&reason=invalid_state');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('authorize stores a 10-minute state under a hashed key and rejects foreign org / wrong vendor', async () => {
    const url = new URL((await svc.authorize(user, '7')).authorizeUrl);
    expect(url.origin + url.pathname).toBe('https://openapi-eu.solaxcloud.com/openapi/auth/oauth/authorize');
    expect(url.searchParams.get('client_id')).toBe('cid');
    expect(url.searchParams.get('redirect_uri')).toBe(redirectUri);
    const state = url.searchParams.get('state')!;
    expect(state).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(setCalls[0].slice(2)).toEqual(['EX', 600]);
    expect(setCalls[0][0]).not.toContain(state);
    expect(JSON.parse(setCalls[0][1] as string)).toEqual({ orgId: '1', siteId: '5', connectionId: '7', userId: '9' });
    await expect(svc.authorize({ organizationId: '2' } as never, '7')).rejects.toMatchObject({ status: 404 });
    owned.mockResolvedValueOnce(conn({ vendor: 'deye' }));
    await expect(svc.authorize(user, '7')).rejects.toMatchObject({ status: 400 });
    owned.mockResolvedValueOnce(conn({ mode: 'bridge' }));
    await expect(svc.authorize(user, '7')).rejects.toMatchObject({ status: 400 });
  });

  it('happy path seals the token pair, keeps credentials, redirects without code', async () => {
    tokenOk();
    const state = await stateFrom();
    const to = await svc.callback(CODE, state);
    expect(to).toBe('/sites/5/monitoring?solax=connected');
    expect(to).not.toContain(CODE); expect(to).not.toContain(state);
    const [url, init] = fetchMock.mock.calls[0] as [string, { body: string; headers: Record<string, string> }];
    expect(url).toBe('https://openapi-eu.solaxcloud.com/openapi/auth/oauth/token');
    expect(init.headers['Content-Type']).toBe('application/x-www-form-urlencoded');
    const form = new URLSearchParams(init.body);
    expect(Object.fromEntries(form)).toEqual({ client_id: 'cid', client_secret: 'csecret', grant_type: 'authorization_code', code: CODE, redirect_uri: redirectUri });
    const opened = vault.open(sealed, '1', '5');
    expect(opened).toMatchObject({ clientId: 'cid', clientSecret: 'csecret', accessToken: 'AT-1', refreshToken: 'RT-1' });
    expect(new Date(opened.accessTokenExpiresAt).getTime()).toBeGreaterThan(Date.now() + 86_000_000);
    expect(updates[0]).toMatchObject({ status: 'pending', statusMessage: null, updatedBy: '9' });
  });

  it('a reused state fails the second time and exchanges only once', async () => {
    tokenOk();
    const state = await stateFrom();
    expect(await svc.callback(CODE, state)).toContain('solax=connected');
    expect(await svc.callback(CODE, state)).toBe('/settings?solax=error&reason=invalid_state');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('failed exchange (HTTP error, non-zero code, missing refresh token) → exchange_failed, credentials untouched', async () => {
    const before = sealed;
    fetchMock.mockResolvedValueOnce({ ok: false, status: 500, headers: new Headers(), text: async () => `boom ${CODE}` });
    expect(await svc.callback(CODE, await stateFrom())).toBe('/settings?solax=error&reason=exchange_failed');
    fetchMock.mockResolvedValueOnce({ ok: true, headers: new Headers(), text: async () => JSON.stringify({ code: 10001, message: `bad ${CODE}` }) });
    expect(await svc.callback(CODE, await stateFrom())).toBe('/settings?solax=error&reason=exchange_failed');
    fetchMock.mockResolvedValueOnce({ ok: true, headers: new Headers(), text: async () => JSON.stringify({ code: 0, result: { access_token: 'AT-1', expires_in: 5 } }) });
    expect(await svc.callback(CODE, await stateFrom())).toBe('/settings?solax=error&reason=exchange_failed');
    expect(sealed).toBe(before);
  });

  it('credentials edited during the exchange are not overwritten', async () => {
    tokenOk();
    const state = await stateFrom();
    fetchMock.mockImplementation(async () => { sealed = sealCreds({ clientId: 'other', clientSecret: 'csecret' }); return { ok: true, headers: new Headers(), text: async () => JSON.stringify({ code: 0, result: { access_token: 'AT-1', refresh_token: 'RT-1', expires_in: 60 } }) }; });
    expect(await svc.callback(CODE, state)).toBe('/settings?solax=error&reason=connection_unavailable');
    expect(vault.open(sealed, '1', '5')).toEqual({ clientId: 'other', clientSecret: 'csecret' });
  });

  describe('flagged demo org (one sign-in only)', () => {
    const tokens = { refreshToken: 'RT-0', accessToken: 'AT-0', accessTokenExpiresAt: new Date(Date.now() + 3_600_000).toISOString() };
    beforeEach(() => { orgRow = { isDemo: true, allowRealConnections: true, solaxOauthEnabled: true }; });
    it('authorize works before OAuth completed, refuses with 409 afterwards and mints no state', async () => {
      await expect(svc.authorize(user, '7')).resolves.toHaveProperty('authorizeUrl');
      sealed = sealCreds({ clientId: 'cid', clientSecret: 'csecret', ...tokens });
      setCalls.length = 0;
      await expect(svc.authorize(user, '7')).rejects.toMatchObject({ status: 409 });
      expect(setCalls).toHaveLength(0);
    });
    it('the callback refuses before spending the code when OAuth already completed', async () => {
      const state = await stateFrom();
      sealed = sealCreds({ clientId: 'cid', clientSecret: 'csecret', ...tokens });
      expect(await svc.callback(CODE, state)).toBe('/settings?solax=error&reason=oauth_completed');
      expect(fetchMock).not.toHaveBeenCalled();
    });
    it('the callback re-checks inside the transaction (a concurrent sign-in finished during the exchange)', async () => {
      tokenOk();
      const state = await stateFrom();
      fetchMock.mockImplementation(async () => { sealed = sealCreds({ clientId: 'cid', clientSecret: 'csecret', ...tokens }); return { ok: true, headers: new Headers(), text: async () => JSON.stringify({ code: 0, result: { access_token: 'AT-1', refresh_token: 'RT-1', expires_in: 86399 } }) }; });
      expect(await svc.callback(CODE, state)).toBe('/settings?solax=error&reason=oauth_completed');
      expect(updates).toHaveLength(0);
    });
    it('a non-demo org is not restricted', async () => {
      orgRow = { isDemo: false, allowRealConnections: false };
      sealed = sealCreds({ clientId: 'cid', clientSecret: 'csecret', ...tokens });
      await expect(svc.authorize(user, '7')).resolves.toHaveProperty('authorizeUrl');
    });
  });

  describe('off-switch (flagged demo org, solaxOauthEnabled = false)', () => {
    beforeEach(() => { orgRow = { isDemo: true, allowRealConnections: true, solaxOauthEnabled: false }; });
    it('authorize is refused with 409 and mints no state', async () => {
      await expect(svc.authorize(user, '7')).rejects.toMatchObject({ status: 409 });
      expect(setCalls).toHaveLength(0);
    });
    it('a state minted while the switch was on is refused before the code is exchanged', async () => {
      orgRow.solaxOauthEnabled = true;
      const state = await stateFrom();
      orgRow.solaxOauthEnabled = false;
      expect(await svc.callback(CODE, state)).toBe('/settings?solax=error&reason=oauth_disabled');
      expect(fetchMock).not.toHaveBeenCalled();
      expect(updates).toHaveLength(0);
    });
    it('switching it on restores authorize and the callback', async () => {
      orgRow.solaxOauthEnabled = true; tokenOk();
      expect(await svc.callback(CODE, await stateFrom())).toBe('/sites/5/monitoring?solax=connected');
    });
    it('a non-demo org is unaffected even though its flag is 0', async () => {
      orgRow = { isDemo: false, allowRealConnections: false, solaxOauthEnabled: false };
      await expect(svc.authorize(user, '7')).resolves.toHaveProperty('authorizeUrl');
    });
  });

  it('no log line contains the code, state or tokens, on success or failure', async () => {
    tokenOk();
    const s1 = await stateFrom(); await svc.callback(CODE, s1);
    const s2 = await stateFrom(); fetchMock.mockRejectedValueOnce(new Error(`network ${CODE}`)); await svc.callback(CODE, s2);
    await svc.callback(CODE, 'x'.repeat(43));
    expect(logged.length).toBeGreaterThan(0);
    const all = logged.join('\n');
    for (const secret of [CODE, s1, s2, 'AT-1', 'RT-1', 'csecret']) expect(all).not.toContain(secret);
  });
});

describe('IntegrationsController SolaX routes', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { IntegrationsController } = require('./integrations.controller') as typeof import('./integrations.controller');
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { IS_PUBLIC } = require('../../common/decorators') as typeof import('../../common/decorators');
  const proto = IntegrationsController.prototype;

  it('callback is public, authorize is not; callback 302s with no-store and the service-built path only', async () => {
    expect(Reflect.getMetadata(IS_PUBLIC, proto.solaxCallback)).toBe(true);
    expect(Reflect.getMetadata(IS_PUBLIC, proto.solaxAuthorize)).toBeUndefined();
    const headers: Record<string, string> = {};
    const res = { setHeader: (k: string, v: string) => { headers[k] = v; return res; }, redirect: jest.fn() };
    const solax = { callback: jest.fn().mockResolvedValue('/settings?solax=error&reason=invalid_state') };
    const ctrl = new IntegrationsController({} as never, {} as never, solax as never);
    await ctrl.solaxCallback('c', 's', undefined, undefined, res as never);
    await ctrl.solaxCallback(undefined, 's', 'x', undefined, res as never);
    expect(solax.callback).toHaveBeenNthCalledWith(1, 'c', 's', false);
    expect(solax.callback).toHaveBeenNthCalledWith(2, undefined, 's', true);
    expect(res.redirect).toHaveBeenNthCalledWith(1, 302, '/settings?solax=error&reason=invalid_state');
    expect(headers).toEqual({ 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' });
  });
});

describe('parseSolaxRedirectUri', () => {
  const D = 'https://energy-ai.dtsolar.vn/api/v1/integrations/solax/oauth/callback';
  it('defaults and accepts https', () => {
    expect(parseSolaxRedirectUri({})).toBe(D);
    expect(parseSolaxRedirectUri({ SOLAX_OAUTH_REDIRECT_URI: ' https://x.example/cb ' })).toBe('https://x.example/cb');
  });
  it('allows http localhost/127.0.0.1 only outside production', () => {
    for (const h of ['http://localhost:3001/cb', 'http://127.0.0.1:3001/cb']) {
      expect(parseSolaxRedirectUri({ SOLAX_OAUTH_REDIRECT_URI: h })).toBe(h);
      expect(parseSolaxRedirectUri({ SOLAX_OAUTH_REDIRECT_URI: h, NODE_ENV: 'test' })).toBe(h);
      expect(() => parseSolaxRedirectUri({ SOLAX_OAUTH_REDIRECT_URI: h, NODE_ENV: 'production' })).toThrow(/SOLAX_OAUTH_REDIRECT_URI/);
    }
  });
  it.each(['http://evil.example/cb', 'ftp://x/cb', 'https://u:p@x/cb', 'https://x/cb?a=1', 'https://x/cb#f', 'not a url'])('rejects %s', (v) => {
    expect(() => parseSolaxRedirectUri({ SOLAX_OAUTH_REDIRECT_URI: v })).toThrow(/SOLAX_OAUTH_REDIRECT_URI/);
  });
});
