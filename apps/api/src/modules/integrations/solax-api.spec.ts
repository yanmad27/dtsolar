import { Logger } from '@nestjs/common';
import { INTEGRATION_BRANDS } from './brands';
import { solaxBusinessType, solaxHost, solaxPull, solaxStatus, SOLAX_PLANT_ID } from './solax-api';
import { VendorError } from './vendor-http';
import { leaseGuardedPersist } from './lease-persist';
import { CredentialVault } from './credential-vault';

// Fixtures copy the SHAPE of real SolaX responses; every identifier is fake.
const PLANT = '1234567890123456789';
const sn = (i: number) => `TESTSN${String(i).padStart(10, '0')}`;
const device = (i: number, over: Record<string, unknown> = {}) => ({ deviceModel: 11, armVersion: '1.00', dspVersion: '1.00', ratedPower: 1.5, deviceModelName: 'X1-Test-LV', gwDeviceModelName: 'X1-Test-LV',
  registerNo: `TESTREG${i}`, deviceSn: sn(i), plantId: PLANT, onlineStatus: 1, flag: 0, gwDeviceType: 9, gwDeviceModel: 9021, gwSoftwareVersion: '1.00', ...over });
const live = (i: number, over: Record<string, unknown> = {}) => ({ deviceStatus: 102, dataTime: '2026-01-02T04:15:00.000+00:00', plantLocalTime: '2026-01-02 11:15:00', deviceSn: sn(i), registerNo: `TESTREG${i}`,
  acPower1: 1234, acPower2: null, acPower3: null, totalActivePower: null, inverterTemperature: 33.3, dailyYield: 11.1, totalYield: 1111.1, dailyACOutput: 22.2, totalACOutput: 2222.2, MPPTTotalInputPower: 1234, mpptMap: { MPPT1Power: 111, MPPT1Voltage: 222, MPPT1Current: 3.3 }, ...over });
const page = (records: unknown[], current = 1, pages = 1) => ({ code: 10000, result: { total: records.length, pages, current, records, size: 10 }, traceId: 'TESTTRACE' });
const tokenOk = (access = 'APPTOKEN-1') => ({ code: 0, result: { access_token: access, token_type: 'bearer', expires_in: 2591999, scope: 'all', grant_type: 'client_credentials', auth_station: 'all' } });

type Handler = (url: URL, init: RequestInit) => unknown;
let calls: { url: URL; init: RequestInit }[];
let routes: Handler[];
const respond = (body: unknown) => ({ ok: true, headers: new Headers(), text: async () => JSON.stringify(body) });
let persisted: Record<string, string>[];
const persist = async (p: Record<string, string>) => { persisted.push(p); };
const cfg = { region: 'eu', businessType: '1' };
const baseCreds = { clientId: 'cid-test', clientSecret: 'secret-test' };
const run = (creds: Record<string, string> = baseCreds, config = cfg) => solaxPull(PLANT, config, creds, persist, { pauseMs: 0 });
const farFuture = () => new Date(Date.now() + 20 * 86_400_000).toISOString();

beforeEach(() => {
  calls = []; routes = []; persisted = [];
  global.fetch = jest.fn(async (u: string, init: RequestInit) => {
    const url = new URL(u); calls.push({ url, init });
    const h = routes.shift(); if (!h) throw new Error('unexpected call');
    return respond(h(url, init));
  }) as never;
});
afterEach(() => jest.restoreAllMocks());
const business = (path: string) => calls.filter((c) => c.url.pathname === path);

describe('solaxPull', () => {
  it('mints an app token (client_credentials, form), uses bearer, and persists the token', async () => {
    routes = [() => tokenOk(), () => page([device(1)]), () => ({ code: 10000, result: [live(1)] })];
    const out = await run();
    expect(calls[0].url.href).toBe('https://openapi-eu.solaxcloud.com/openapi/auth/oauth/token');
    expect(calls[0].init.method).toBe('POST');
    expect(Object.fromEntries(new URLSearchParams(String(calls[0].init.body)))).toEqual({ client_id: 'cid-test', client_secret: 'secret-test', grant_type: 'client_credentials' });
    expect((calls[1].init.headers as Record<string, string>).Authorization).toBe('bearer APPTOKEN-1');
    expect(calls[1].url.searchParams.get('plantId')).toBe(PLANT);
    expect(persisted).toHaveLength(1);
    expect(persisted[0]).toMatchObject({ appAccessToken: 'APPTOKEN-1' });
    expect(Date.parse(persisted[0].appAccessTokenExpiresAt)).toBeGreaterThan(Date.now() + 29 * 86_400_000);
    expect(out).toEqual([{ serial: sn(1), model: 'X1-Test-LV', recordedAt: '2026-01-02T04:15:00.000Z', status: 'online', powerKw: 1.234, energyTodayKwh: 11.1, energyTotalKwh: 1111.1, temperatureC: 33.3 }]);
  });

  it('reuses a cached token until less than a day before expiry, then re-mints', async () => {
    routes = [() => page([device(1)]), () => ({ code: 10000, result: [live(1)] })];
    await run({ ...baseCreds, appAccessToken: 'CACHED', appAccessTokenExpiresAt: farFuture() });
    expect(calls.map((c) => c.url.pathname)).not.toContain('/openapi/auth/oauth/token');
    expect((calls[0].init.headers as Record<string, string>).Authorization).toBe('bearer CACHED');
    calls = [];
    routes = [() => tokenOk('APPTOKEN-2'), () => page([device(1)]), () => ({ code: 10000, result: [live(1)] })];
    await run({ ...baseCreds, appAccessToken: 'OLD', appAccessTokenExpiresAt: new Date(Date.now() + 3_600_000).toISOString() });
    expect(business('/openapi/auth/oauth/token')).toHaveLength(1);
  });

  it('re-mints once on an auth failure code and retries once; a second failure is a VendorError', async () => {
    routes = [() => ({ code: 10402, message: 'token bad' }), () => tokenOk('APPTOKEN-NEW'), () => page([device(1)]), () => ({ code: 10000, result: [live(1)] })];
    await run({ ...baseCreds, appAccessToken: 'STALE', appAccessTokenExpiresAt: farFuture() });
    expect(persisted.at(-1)).toMatchObject({ appAccessToken: 'APPTOKEN-NEW' });
    expect((calls[2].init.headers as Record<string, string>).Authorization).toBe('bearer APPTOKEN-NEW');
    calls = [];
    routes = [() => ({ code: 10402 }), () => tokenOk('APPTOKEN-X'), () => ({ code: 10402 })];
    await expect(run({ ...baseCreds, appAccessToken: 'STALE', appAccessTokenExpiresAt: farFuture() })).rejects.toThrow(VendorError);
    expect(business('/openapi/auth/oauth/token')).toHaveLength(1);
  });

  it('pages the device list until pages is exhausted', async () => {
    routes = [() => tokenOk(), (u) => { expect(u.searchParams.get('pageNo')).toBe('1'); return page([device(1)], 1, 2); }, (u) => { expect(u.searchParams.get('pageNo')).toBe('2'); return page([device(2)], 2, 2); },
      () => ({ code: 10000, result: [live(1), live(2)] })];
    const out = await run();
    expect(out.map((r) => r.serial)).toEqual([sn(1), sn(2)]);
    expect(business('/openapi/v2/device/page_device_info')).toHaveLength(2);
  });

  it('batches 11 serials into two realtime calls of 10 and 1', async () => {
    const ids = Array.from({ length: 11 }, (_, i) => i + 1);
    routes = [() => tokenOk(), () => page(ids.slice(0, 10).map((i) => device(i)), 1, 2), () => page([device(11)], 2, 2),
      (u) => ({ code: 10000, result: u.searchParams.get('snList')!.split(',').map((s) => live(Number(s.slice(-10)))) }),
      (u) => ({ code: 10000, result: u.searchParams.get('snList')!.split(',').map((s) => live(Number(s.slice(-10)))) })];
    const out = await run();
    const rt = business('/openapi/v2/device/realtime_data');
    expect(rt.map((c) => c.url.searchParams.get('snList')!.split(',').length)).toEqual([10, 1]);
    expect(out).toHaveLength(11);
  });

  it('converts W→kW for businessType 1, keeps kW for 4, sums phases, falls back to totalActivePower', async () => {
    routes = [() => tokenOk(), () => page([device(1), device(2)]), () => ({ code: 10000, result: [live(1, { acPower1: 1000, acPower2: 500, acPower3: 500 }), live(2, { acPower1: null, totalActivePower: 250 })] })];
    const out = await run();
    expect(out.map((r) => r.powerKw)).toEqual([2, 0.25]);
    calls = [];
    routes = [() => tokenOk(), () => page([device(1)]), () => ({ code: 10000, result: [live(1, { acPower1: 12.5 })] })];
    expect((await run(baseCreds, { region: 'eu', businessType: '4' }))[0].powerKw).toBe(12.5);
    expect(business('/openapi/v2/device/realtime_data')[0].url.searchParams.get('businessType')).toBe('4');
  });

  it('clamps negative (charging) power to zero for the phase sum and the totalActivePower fallback', async () => {
    routes = [() => tokenOk(), () => page([device(1), device(2), device(3)]), () => ({ code: 10000, result: [live(1, { acPower1: -300 }), live(2, { acPower1: null, totalActivePower: -2500 }), live(3, { acPower1: 300, acPower2: -100 })] })];
    const out = await run();
    expect(out.map((r) => r.powerKw)).toEqual([0, 0, 0.2]);
    expect(out.every((r) => (r.powerKw ?? 0) >= 0)).toBe(true);
  });

  it('a missing or non-finite pages value is a structure error, not a silent stop after page 1', async () => {
    for (const pages of [undefined, null, 'x']) {
      calls = [];
      routes = [() => ({ code: 10000, result: { total: 1, current: 1, records: [device(1)], size: 10, ...(pages === undefined ? {} : { pages }) } })];
      await expect(run({ ...baseCreds, appAccessToken: 'C', appAccessTokenExpiresAt: farFuture() })).rejects.toThrow(/khác tài liệu/);
    }
  });

  it('maps statuses; unknown codes warn instead of crashing; offline devices have no power', async () => {
    expect(solaxStatus(102, 1)).toBe('online');
    expect(solaxStatus(100, 1)).toBe('online');
    expect(solaxStatus(103, 1)).toBe('warning');
    expect(solaxStatus(104, 1)).toBe('warning');
    expect(solaxStatus(131, 1)).toBe('online');
    for (const c of [136, 137, 138, 139]) expect(solaxStatus(c, 1)).toBe('online');
    expect(solaxStatus(140, 1)).toBe('warning');
    expect(solaxStatus(null, 1)).toBe('warning');
    expect(solaxStatus(102, 0)).toBe('offline');
    const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    expect(solaxStatus(999, 1)).toBe('warning');
    expect(warn).toHaveBeenCalled();
    routes = [() => tokenOk(), () => page([device(1, { onlineStatus: 0 })]), () => ({ code: 10000, result: [live(1)] })];
    const out = await run();
    expect(out[0]).toMatchObject({ status: 'offline', powerKw: null });
  });

  it('handles missing fields, skips records without dataTime, and fails when nothing is readable', async () => {
    routes = [() => tokenOk(), () => page([device(1), device(2), device(3)]), () => ({ code: 10000, result: [
      live(1, { dataTime: null }), live(2, { dailyYield: null, totalYield: null, dailyACOutput: null, totalACOutput: null, inverterTemperature: null, acPower1: null, totalActivePower: null }), live(3, { dataTime: 'not a date' })] })];
    const out = await run();
    expect(out).toEqual([{ serial: sn(2), model: 'X1-Test-LV', recordedAt: '2026-01-02T04:15:00.000Z', status: 'online', powerKw: null, energyTodayKwh: null, energyTotalKwh: null, temperatureC: null }]);
    routes = [() => page([device(1)]), () => ({ code: 10000, result: [live(1, { dataTime: null })] })];
    await expect(run({ ...baseCreds, appAccessToken: 'C', appAccessTokenExpiresAt: farFuture() })).rejects.toThrow(/dữ liệu đo/);
  });

  it('rejects devices of another plant or outside the requested serials; empty plants fail', async () => {
    routes = [() => tokenOk(), () => page([device(1, { plantId: '9999999999999999999' })])];
    await expect(run()).rejects.toThrow(/ngoài trạm/);
    routes = [() => page([device(1)]), () => ({ code: 10000, result: [live(2)] })];
    await expect(run({ ...baseCreds, appAccessToken: 'C', appAccessTokenExpiresAt: farFuture() })).rejects.toThrow(/ngoài danh sách/);
    routes = [() => page([])];
    await expect(run({ ...baseCreds, appAccessToken: 'C', appAccessTokenExpiresAt: farFuture() })).rejects.toThrow(/chưa có inverter/);
    routes = [() => ({ code: 10000, result: { total: 0, pages: 0, current: 1, records: null, size: 10 } })];
    await expect(run({ ...baseCreds, appAccessToken: 'C', appAccessTokenExpiresAt: farFuture() })).rejects.toThrow(VendorError);
  });

  it.each([[10406, 120], [11500, 120], [10405, 3600], [10403, 300], [10500, 300], [10505, 300], [10506, 300], [10001, 300]])('business code %s → VendorError (retry %s s) without echoing upstream text', async (code, retry) => {
    routes = [() => ({ code, message: 'UPSTREAM-SECRET-TEXT' })];
    const e = await run({ ...baseCreds, appAccessToken: 'C', appAccessTokenExpiresAt: farFuture() }).catch((x) => x);
    expect(e).toBeInstanceOf(VendorError);
    expect(e.retryAfterSeconds).toBe(retry);
    expect(e.message).not.toContain('UPSTREAM-SECRET-TEXT');
  });

  it('token endpoint failure (non-zero code or missing token) is a VendorError', async () => {
    routes = [() => ({ code: 10401, message: 'bad' })];
    await expect(run()).rejects.toThrow(/Client ID/);
    routes = [() => ({ code: 0, result: { expires_in: 5 } })];
    await expect(run()).rejects.toThrow(VendorError);
  });
});

describe('SolaX validation', () => {
  it('region and businessType use own-property checks; plant ids are digits up to 30', () => {
    expect(solaxHost({})).toBe('https://openapi-eu.solaxcloud.com');
    expect(solaxHost({ region: 'in' })).toBe('https://openapi-in.solaxcloud.com');
    for (const r of ['__proto__', 'constructor', 'toString', 'us']) expect(() => solaxHost({ region: r })).toThrow(VendorError);
    expect(solaxBusinessType({})).toBe('1'); expect(solaxBusinessType({ businessType: '4' })).toBe('4');
    for (const b of ['2', '0', '04', 'x']) expect(() => solaxBusinessType({ businessType: b })).toThrow(VendorError);
    expect(SOLAX_PLANT_ID.test(PLANT)).toBe(true);
    for (const p of ['0123', '12a', '', '1'.repeat(31), '-1']) expect(SOLAX_PLANT_ID.test(p)).toBe(false);
  });
  it('a bad region or plant id never reaches the network', async () => {
    await expect(solaxPull(PLANT, { region: 'constructor' }, baseCreds, persist, { pauseMs: 0 })).rejects.toThrow(VendorError);
    await expect(solaxPull('12ab', cfg, baseCreds, persist, { pauseMs: 0 })).rejects.toThrow(VendorError);
    await expect(solaxPull(PLANT, cfg, { clientId: 'x' }, persist, { pauseMs: 0 })).rejects.toThrow(VendorError);
    expect(calls).toHaveLength(0);
  });
  it('brand registry exposes native SolaX with the OAuth callback credential keys', () => {
    const b = INTEGRATION_BRANDS.find((x) => x.vendor === 'solax')!;
    expect(b.native).toBe(true);
    expect(b.credentialFields.map((f) => f.key)).toEqual(['clientId', 'clientSecret']);
    expect(b.configFields.map((f) => f.key)).toEqual(['region', 'businessType']);
    expect(INTEGRATION_BRANDS.filter((x) => x.native).map((x) => x.vendor).sort()).toEqual(['deye', 'solax', 'solis']);
  });
});

describe('OAuth upkeep (refresh_token)', () => {
  const upkeepCreds = (expiresInMs: number) => ({ ...baseCreds, refreshToken: 'RT-OLD', accessToken: 'AT-OLD', accessTokenExpiresAt: new Date(Date.now() + expiresInMs).toISOString(), appAccessToken: 'C', appAccessTokenExpiresAt: farFuture() });
  const snapshot = () => [() => page([device(1)]), () => ({ code: 10000, result: [live(1)] })];

  it('refreshes within 2 h of expiry using Basic auth and re-seals the new pair', async () => {
    routes = [() => ({ code: 0, result: { access_token: 'AT-NEW', refresh_token: 'RT-NEW', expires_in: 86399 } }), ...snapshot()];
    await run(upkeepCreds(3_600_000));
    expect(calls[0].url.pathname).toBe('/openapi/auth/oauth/token');
    expect(Object.fromEntries(new URLSearchParams(String(calls[0].init.body)))).toEqual({ grant_type: 'refresh_token', refresh_token: 'RT-OLD' });
    expect((calls[0].init.headers as Record<string, string>).Authorization).toBe(`basic ${Buffer.from('cid-test:secret-test').toString('base64')}`);
    expect(persisted[0]).toMatchObject({ accessToken: 'AT-NEW', refreshToken: 'RT-NEW' });
  });
  it('does nothing when the token is healthy or there is no refresh token', async () => {
    routes = snapshot(); await run(upkeepCreds(10 * 3_600_000));
    expect(business('/openapi/auth/oauth/token')).toHaveLength(0);
    calls = []; routes = snapshot();
    await run({ ...upkeepCreds(0), refreshToken: '' });
    expect(business('/openapi/auth/oauth/token')).toHaveLength(0);
  });
  it('a refresh failure is logged with a fixed message and does not fail the snapshot', async () => {
    const logged: string[] = [];
    for (const m of ['log', 'warn', 'error', 'debug', 'verbose'] as const) jest.spyOn(Logger.prototype, m).mockImplementation((...a: unknown[]) => { logged.push(JSON.stringify(a)); });
    routes = [() => ({ code: 10401, message: 'refresh RT-OLD rejected' }), ...snapshot()];
    const out = await run(upkeepCreds(-1000));
    expect(out).toHaveLength(1);
    expect(logged.filter((l) => !l.includes('\"target\"'))).toEqual([JSON.stringify(['SolaX OAuth refresh rejected; marked for re-authorization'])]);
  });
  it.each([11500, 10405, 10406, 10001])('a transient/other refresh code %s sets no marker and is retried next sync', async (code) => {
    routes = [() => ({ code, message: 'no' }), ...snapshot()];
    await run(upkeepCreds(0));
    expect(persisted).toEqual([]);
    calls = []; routes = [() => ({ code, message: 'no' }), ...snapshot()];
    await run(upkeepCreds(0));
    expect(business('/openapi/auth/oauth/token')).toHaveLength(1);
  });
  it.each([10400, 10401, 10402])('a definitive rejection %s leaves a marker and is skipped on the next sync; a network failure is retried', async (code) => {
    routes = [() => ({ code, message: 'no' }), ...snapshot()];
    await run(upkeepCreds(0));
    expect(persisted).toEqual([{ refreshFailed: '1' }]);
    calls = []; routes = snapshot();
    await run({ ...upkeepCreds(0), refreshFailed: '1' });
    expect(business('/openapi/auth/oauth/token')).toHaveLength(0);
    calls = []; persisted = [];
    global.fetch = jest.fn(async (u: string, init: RequestInit) => { calls.push({ url: new URL(u), init }); if (calls.length === 1) throw new Error('network'); return respond(routes.shift()!(new URL(u), init)); }) as never;
    routes = snapshot();
    await run(upkeepCreds(0));
    expect(persisted).toEqual([]);
  });
  it('a refresh accepted by SolaX but not saved fails the sync visibly with a fixed message', async () => {
    const logged: string[] = [];
    jest.spyOn(Logger.prototype, 'error').mockImplementation((...a: unknown[]) => { logged.push(JSON.stringify(a)); });
    routes = [() => ({ code: 0, result: { access_token: 'AT-NEW', refresh_token: 'RT-NEW', expires_in: 86399 } })];
    const failing = async () => { throw new VendorError('Phiên đồng bộ đã hết hạn'); };
    const e = await solaxPull(PLANT, cfg, upkeepCreds(0), failing, { pauseMs: 0 }).catch((x) => x);
    expect(e).toBeInstanceOf(VendorError);
    expect(e.message).toBe('SolaX đã làm mới token nhưng không lưu được; cần ủy quyền lại SolaX');
    expect(logged).toEqual([JSON.stringify(['SolaX OAuth refresh accepted but credentials could not be saved'])]);
  });
  it('no token or secret reaches any log line across mint, re-mint, refresh and failure paths', async () => {
    const logged: string[] = [];
    for (const m of ['log', 'warn', 'error', 'debug', 'verbose'] as const) jest.spyOn(Logger.prototype, m).mockImplementation((...a: unknown[]) => { logged.push(JSON.stringify(a)); });
    routes = [() => ({ code: 0, result: { access_token: 'AT-NEW', refresh_token: 'RT-NEW', expires_in: 5000 } }), () => ({ code: 10402 }), () => tokenOk('APPTOKEN-LOG'), () => page([device(1)]), () => ({ code: 10000, result: [live(1, { deviceStatus: 777 })] })];
    await run({ ...upkeepCreds(0), appAccessToken: 'STALE-LOG' });
    routes = [() => ({ code: 10406, message: 'x' })];
    await run(upkeepCreds(10 * 3_600_000)).catch(() => undefined);
    const all = logged.join('\n');
    for (const secret of ['secret-test', 'APPTOKEN-LOG', 'STALE-LOG', 'AT-NEW', 'RT-NEW', 'RT-OLD', 'AT-OLD']) expect(all).not.toContain(secret);
  });
});

describe('leaseGuardedPersist', () => {
  const vault = new CredentialVault({ integrationsKey: 'a'.repeat(64) } as never);
  const mk = (affected: number) => { const update = jest.fn(async () => ({ affected })); return { update, ds: { getRepository: () => ({ update }) } as never }; };
  it('writes only under the same lease and an unexpired lock, and updates the in-memory credentials', async () => {
    const { update, ds } = mk(1); const opened: Record<string, string> = { clientId: 'a', clientSecret: 'b' };
    await leaseGuardedPersist(ds, vault, '1', '7', '5', 'lease-1', opened)({ appAccessToken: 'T' });
    const where = (update.mock.calls[0] as unknown[])[0] as Record<string, unknown>;
    expect(where).toMatchObject({ id: '7', organizationId: '1', leaseId: 'lease-1' });
    expect((where.lockedUntil as { type: string }).type).toBe('moreThan');
    expect(opened.appAccessToken).toBe('T');
  });
  it('an expired lease (no row affected) writes nothing, throws, and leaves memory untouched', async () => {
    const { ds } = mk(0); const opened: Record<string, string> = { clientId: 'a' };
    await expect(leaseGuardedPersist(ds, vault, '1', '7', '5', 'lease-1', opened)({ appAccessToken: 'T' })).rejects.toThrow(/hết hạn/);
    expect(opened).toEqual({ clientId: 'a' });
  });
});
