import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { WIND_DIRECTIONS, type ListResponse, type SiteDaySummaryDto, type SiteDeviceDto, type SiteEventDto, type SiteEventsSummary } from '@dt/shared';
import { AppModule } from '../src/app.module';
import { setupApp } from '../src/app.setup';
import { loadEnv } from '../src/config/env';
import { bearer } from './helpers';

loadEnv();
let app: INestApplication;
let http: ReturnType<typeof request>;
let ds: DataSource;
const created: string[] = [];
const uniq = () => `MF${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`.toUpperCase();
const DEMO_NOW = '2025-01-20 05:45:00'; // 20/01/2025 12:45 VN

interface Tenant { code: string; token: string; org: string; site: string; devices: string[] }
async function mkTenant(demoNow: string | null, tag: string, count = 4): Promise<Tenant> {
  const code = uniq(); created.push(code);
  const res = await http.post('/api/v1/auth/signup').send({ organizationName: 'Công ty GS', organizationCode: code, fullName: 'Chủ', email: 'o@gs.vn', password: 'matkhau123' }).expect(201);
  const token = res.body.accessToken as string;
  const org = String((await ds.query('SELECT id FROM organizations WHERE code = $1', [code]))[0].id);
  if (demoNow) await ds.query('UPDATE organizations SET demo_now = $1 WHERE id = $2', [demoNow, org]);
  const customer = (await http.post('/api/v1/customers').set(bearer(token)).send({ name: 'Khách GS' }).expect(201)).body.id as string;
  const devices = Array.from({ length: count }, (_, k) => k + 1).map((i) => ({ type: 'inverter', vendor: 'growatt', serial: `${tag}-INV-${String(i).padStart(2, '0')}`, ratedKw: 50 }));
  const site = (await http.post('/api/v1/sites').set(bearer(token)).send({ customerId: customer, name: `Site ${tag}`, capacityKwp: 100, connectorVendor: 'growatt', devices }).expect(201)).body as { id: string; devices: { id: string; serial: string }[] };
  const ids = [...site.devices].sort((a, b) => a.serial.localeCompare(b.serial)).map((d) => d.id);
  return { code, token, org, site: site.id, devices: ids };
}
type Row = [dev: number, at: string, powerKw: number, energy: number, v: number | null, a: number | null, t: number | null];
async function samples(t: Tenant, rows: Row[]): Promise<void> {
  for (const [d, at, p, e, v, a, tc] of rows) {
    await ds.query('INSERT INTO telemetry_samples (organization_id, site_id, device_id, recorded_at, power_kw, energy_interval_kwh, energy_total_kwh, voltage_v, current_a, temperature_c) VALUES ($1, $2, $3, $4, $5, $6, 0, $7, $8, $9)', [t.org, t.site, t.devices[d], at.replace('T', ' ').replace('Z', ''), p, e, v, a, tc]);
  }
}
const wx = (t: Tenant, at: string, irr: number, temp: number, hum: number, wind: number, cloud: number) =>
  ds.query('INSERT INTO site_weather_samples (organization_id, site_id, recorded_at, irradiance_wm2, ambient_temp_c, humidity_pct, wind_ms, cloud_pct) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)', [t.org, t.site, at.replace('T', ' ').replace('Z', ''), irr, temp, hum, wind, cloud]);
const summ = (t: Tenant, key: string, scope: string, range: string, value: unknown) =>
  ds.query("INSERT INTO demo_screen_summaries (organization_id, screen, metric_key, scope_key, range_key, value) VALUES ($1, 'monitoring', $2, $3, $4, $5)", [t.org, key, scope, range, JSON.stringify(value)]);

/** Domain fixture (three live inverters + one offline): see the numbers asserted below. */
async function fixture(t: Tenant): Promise<void> {
  const live = [0, 1, 2];
  const V = [[1103.4, 94.8, 51.9], [1101.9, 95.6, 74.0], [1104.7, 93.9, 52.3]];
  const rows: Row[] = [];
  for (const d of live) {
    rows.push([d, '2025-01-18T16:59:00Z', 5, 50, null, null, null]); // 18/01 23:59 VN: the day before "previous"
    rows.push([d, '2025-01-18T17:00:00Z', 0, 1, null, null, null]); // 19/01 00:00 VN: previous day
    rows.push([d, '2025-01-19T04:00:00Z', 8, 2, null, null, null]);
    rows.push([d, '2025-01-19T05:30:00Z', 16, 4, null, null, 40]);
    rows.push([d, '2025-01-19T08:00:00Z', 1, 100, null, null, null]); // after the same-elapsed cut
    rows.push([d, '2025-01-19T16:59:00Z', 1, 100, null, null, null]); // 19/01 23:59 VN
    rows.push([d, '2025-01-19T17:00:00Z', 0, 1, null, null, null]); // 20/01 00:00 VN: today
    rows.push([d, '2025-01-20T04:00:00Z', 10, 2.5, 999, 1, 30]);
    rows.push([d, '2025-01-20T05:30:00Z', 20, 5, V[d][0], V[d][1], V[d][2]]);
    rows.push([d, '2025-01-20T05:50:00Z', 77, 100, 1, 1, 99]); // after org now: never read
  }
  await samples(t, rows);
  await ds.query("UPDATE devices SET status = 'warning' WHERE id = $1", [t.devices[1]]);
  await ds.query("UPDATE devices SET status = 'offline' WHERE id = $1", [t.devices[3]]);
  await wx(t, '2025-01-19T04:00:00Z', 400, 30, 60, 2, 10); await wx(t, '2025-01-19T05:30:00Z', 600, 31, 60, 2, 10);
  await wx(t, '2025-01-20T04:00:00Z', 500, 30, 60, 2, 10); await wx(t, '2025-01-20T05:30:00Z', 700, 31.5, 61, 3.2, 30);
  await wx(t, '2025-01-20T05:50:00Z', 1, 99, 1, 9, 99);
}

let A: Tenant; let B: Tenant; let C: Tenant; let D: Tenant; let E: Tenant; let F: Tenant;
const sum = (t: Tenant, q: Record<string, string>) => http.get(`/api/v1/sites/${t.site}/monitoring/summary`).query(q).set(bearer(t.token));

beforeAll(async () => {
  process.env.AUTH_THROTTLE_LIMIT = '1000';
  const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
  app = mod.createNestApplication();
  setupApp(app);
  await app.init();
  await app.listen(0, '127.0.0.1'); // #112: loopback-only, see test/env.ts
  ds = app.get(DataSource);
  http = request(app.getHttpServer());
  A = await mkTenant(DEMO_NOW, 'FA'); B = await mkTenant(null, 'FB'); C = await mkTenant(DEMO_NOW, 'FC'); D = await mkTenant(null, 'FD');
  E = await mkTenant(DEMO_NOW, 'FE', 12); F = await mkTenant(DEMO_NOW, 'FF');
  await fixture(A);
  await fixture(C);
  await fixture(F);
  // E: 12 inverters all above the temperature threshold -> 12 temperature_high + 1 generation_start = 13 events in one day (more than the legacy 8 cap)
  await samples(E, E.devices.map((_, d): Row => [d, '2025-01-20T04:00:00Z', 10, 2, 1000, 90, 80]));
});

afterAll(async () => {
  for (const code of created) {
    const org = '(SELECT id FROM organizations WHERE code = $1)';
    for (const t of ['demo_screen_summaries', 'alert_seen_states', 'alerts', 'telemetry_samples', 'site_weather_samples', 'telemetry_daily', 'telemetry_device_daily', 'site_simulations', 'devices', 'sites', 'customers', 'refresh_tokens', 'refresh_token_families', 'files', 'users', 'roles']) {
      await ds.query(`DELETE FROM ${t} WHERE organization_id = ${org}`, [code]).catch(() => undefined);
    }
    await ds.query('DELETE FROM organizations WHERE code = $1', [code]).catch(() => undefined);
  }
  await app?.close();
});

describe('GET /sites/:id/monitoring/summary (domain)', () => {
  it('defaults to the org-now VN day; today vs previous day over the same elapsed time; future samples are ignored', async () => {
    const d = (await sum(A, {}).then((r) => { expect(r.status).toBe(200); return r; })).body as SiteDaySummaryDto;
    expect([d.date, d.previousDate, d.today]).toEqual(['2025-01-20', '2025-01-19', '2025-01-20']);
    expect([d.from, d.to]).toEqual(['2025-01-19T17:00:00.000Z', '2025-01-20T17:00:00.000Z']);
    expect(d.simulated).toBe(true);
    // today: 3 inverters x (1 + 2.5 + 5) = 25.5 (the 05:50Z sample is after org now); previous (same elapsed, 18/01 16:59Z excluded): 3 x (1 + 2 + 4) = 21
    expect(d.energy).toMatchObject({ value: 25.5, previous: 21, delta: 4.5, deltaPct: 21.4, authored: false, deltaLabel: 'so với hôm qua' });
    expect(d.power).toMatchObject({ value: 60, previous: 48, delta: 12, deltaPct: 25, authored: false });
    expect(d.pr).toMatchObject({ percent: 85, previousPercent: 84, deltaPoints: 1, authored: false });
    expect(d.inverterTemp).toMatchObject({ meanC: 59.4, maxC: 74 });
    expect(d.capacityKwp).toEqual({ value: 100, authored: false });
    expect(d.curve.authored).toBe(false);
    expect(d.curve.points.at(-1)).toMatchObject({ at: '2025-01-20T05:30:00.000Z', powerKw: 60 });
    expect(d.curve.points.every((p) => new Date(p.at as string) <= new Date('2025-01-20T05:45:00Z'))).toBe(true);
  });

  it('a past day compares the FULL previous VN day; samples 1 minute either side of VN midnight land in the right day', async () => {
    const d = (await sum(A, { date: '2025-01-19' }).expect(200)).body as SiteDaySummaryDto;
    // 19/01: 17:00Z(18/01) 1 + 2 + 4 + 100 + 100 = 207 per inverter = 621; previous 18/01 holds only the 16:59Z sample: 3 x 50 = 150
    expect(d.energy).toMatchObject({ value: 621, previous: 150, delta: 471, deltaPct: 314, deltaLabel: 'so với 18/01' });
    expect(d.power.value).toBeNull();
    const w = new Date('2025-01-18T17:00:00Z'); expect(w.toISOString()).toBe(d.from);
  });

  it('accepts from/to ISO instants at VN midnight (same as date) and rejects anything else with 400', async () => {
    const a = (await sum(A, { from: '2025-01-19T17:00:00.000Z', to: '2025-01-20T17:00:00.000Z' }).expect(200)).body as SiteDaySummaryDto;
    expect(a.date).toBe('2025-01-20');
    const b = (await sum(A, { from: '2025-01-20', to: '2025-01-21' }).expect(200)).body as SiteDaySummaryDto;
    expect(b.date).toBe('2025-01-20');
    await sum(A, { from: '2025-01-19T16:59:59.000Z', to: '2025-01-20T17:00:00.000Z' }).expect(400); // not VN midnight
    await sum(A, { from: '2025-01-19T17:00:00.000Z', to: '2025-01-21T17:00:00.000Z' }).expect(400); // two days
    await sum(A, { from: '2025-01-19T17:00:00.000Z' }).expect(400);
    await sum(A, { date: '2025-01-20', from: '2025-01-19T17:00:00.000Z', to: '2025-01-20T17:00:00.000Z' }).expect(400);
    await sum(A, { date: '2025-02-30' }).expect(400);
  });

  it('a future day (after org now) reads nothing', async () => {
    const d = (await sum(A, { date: '2025-01-21' }).expect(200)).body as SiteDaySummaryDto;
    expect(d.energy.value).toBe(0);
    expect(d.hasData).toBe(false);
  });

  it('weather carries windDirection and simulated:true (latest sample at or before org now)', async () => {
    const d = (await sum(A, {}).expect(200)).body as SiteDaySummaryDto;
    expect(d.weather).toMatchObject({ temperatureC: 31.5, humidityPercent: 61, windMs: 3.2, irradianceWm2: 700, condition: 'Ít mây', simulated: true, authored: false });
    expect(WIND_DIRECTIONS as readonly string[]).toContain(d.weather?.windDirection);
    const again = (await sum(A, {}).expect(200)).body as SiteDaySummaryDto;
    expect(again.weather?.windDirection).toBe(d.weather?.windDirection);
    const legacy = (await http.get(`/api/v1/sites/${A.site}/monitoring`).query({ range: 'day', date: '2025-01-20' }).set(bearer(A.token)).expect(200)).body;
    expect(legacy.weather.windDirection).toBe(d.weather?.windDirection);
    expect(legacy.weather.windMs).toBe(3.2); // existing fields unchanged
  });

  it('org isolation, drafts and missing ids return 404', async () => {
    for (const path of ['monitoring/summary', 'monitoring/devices', 'events']) await http.get(`/api/v1/sites/${A.site}/${path}`).set(bearer(B.token)).expect(404);
    await http.get('/api/v1/sites/999999999/events').set(bearer(A.token)).expect(404);
    await http.get('/api/v1/sites/abc/monitoring/summary').set(bearer(A.token)).expect(404);
    await http.get(`/api/v1/sites/${A.site}/events`).expect(401);
    await ds.query("UPDATE sites SET status = 'ban_nhap' WHERE id = $1", [D.site]);
    for (const path of ['monitoring/summary', 'monitoring/devices', 'events']) await http.get(`/api/v1/sites/${D.site}/${path}`).set(bearer(D.token)).expect(404);
  });
});

describe('GET /sites/:id/events', () => {
  const ev = (t: Tenant, q: Record<string, string | number>) => http.get(`/api/v1/sites/${t.site}/events`).query(q).set(bearer(t.token));
  it('default day: derived events newest first, capped at org now', async () => {
    const r = (await ev(A, {}).expect(200)).body as ListResponse<SiteEventDto, SiteEventsSummary>;
    expect(r.total).toBe(3);
    expect(r.items.map((e) => [e.type, e.severity, e.at])).toEqual([
      ['device_offline', 'warning', '2025-01-20T05:45:00.000Z'],
      ['temperature_high', 'warning', '2025-01-20T05:30:00.000Z'], // the 99 °C sample at 05:50Z is after org now
      ['generation_start', 'ok', '2025-01-20T04:00:00.000Z'],
    ]);
    expect(r.items.every((e) => !e.authored)).toBe(true);
    expect(r.summary).toMatchObject({ authored: false, simulated: true, from: '2025-01-19T17:00:00.000Z', to: '2025-01-20T17:00:00.000Z' });
  });
  it('a two-day window pages newest first with a stable total', async () => {
    const q = { from: '2025-01-18T17:00:00.000Z', to: '2025-01-20T17:00:00.000Z', pageSize: 2 };
    const p1 = (await ev(A, { ...q, page: 1 }).expect(200)).body as ListResponse<SiteEventDto>;
    const p2 = (await ev(A, { ...q, page: 2 }).expect(200)).body as ListResponse<SiteEventDto>;
    const p3 = (await ev(A, { ...q, page: 3 }).expect(200)).body as ListResponse<SiteEventDto>;
    expect(p1.total).toBe(5);
    const all = [...p1.items, ...p2.items, ...p3.items];
    expect(all).toHaveLength(5);
    expect(all.map((e) => e.at)).toEqual([...all.map((e) => e.at)].sort().reverse());
    expect(all.slice(3).map((e) => e.type)).toEqual(['stable', 'generation_start']); // 19/01
    expect(p3.items).toHaveLength(1);
  });
  it('validates the window', async () => {
    await ev(A, { from: '2025-01-19T17:00:00.000Z' }).expect(400);
    await ev(A, { from: '2025-01-19T05:00:00.000Z', to: '2025-01-20T17:00:00.000Z' }).expect(400);
    await ev(A, { from: '2024-12-01', to: '2025-02-01' }).expect(400); // > 31 days
    await ev(A, { pageSize: 101 }).expect(400);
  });
});

describe('GET /sites/:id/monitoring/devices', () => {
  it('pages inverters by serial with the latest sample at or before org now; offline shows no live values', async () => {
    const q = { pageSize: 3 };
    const r1 = (await http.get(`/api/v1/sites/${A.site}/monitoring/devices`).query({ ...q, page: 1 }).set(bearer(A.token)).expect(200)).body as ListResponse<SiteDeviceDto>;
    const r2 = (await http.get(`/api/v1/sites/${A.site}/monitoring/devices`).query({ ...q, page: 2 }).set(bearer(A.token)).expect(200)).body as ListResponse<SiteDeviceDto>;
    expect([r1.total, r1.items.length, r2.items.length]).toEqual([4, 3, 1]);
    expect(r1.items.map((d) => [d.code, d.label, d.health, d.voltageV, d.currentA, d.temperatureC])).toEqual([
      ['INV-01', 'INV-01 (String 1)', 'healthy', 1103.4, 94.8, 51.9],
      ['INV-02', 'INV-02 (String 2)', 'minor_warning', 1101.9, 95.6, 74],
      ['INV-03', 'INV-03 (String 3)', 'healthy', 1104.7, 93.9, 52.3],
    ]);
    expect(r1.items[0].sampleAt).toBe('2025-01-20T05:30:00.000Z');
    expect(r2.items[0]).toMatchObject({ code: 'INV-04', health: 'offline', voltageV: null, temperatureC: null, sampleAt: null });
  });
});

describe('authored (R2) figures', () => {
  const rows = (t: Tenant, range: string) => Promise.all([
    summ(t, 'site.header.capacityKwp', t.site, range, { capacityKwp: 86240 }),
    summ(t, 'kpi.today', t.site, range, { powerMwp: 61.2, powerDeltaMwp: 2.8, powerDeltaPct: 4.8, energyMwh: 405.8, energyDeltaPct: 6.2, energyDeltaLabel: 'so với hôm qua' }),
    summ(t, 'curve.day', t.site, range, { unit: 'MWp', hours: ['11:00', '12:00'], values: [58.0, 61.2], totalMwh: 405.8, deltaPct: 6.2, compareDate: '2025-01-19', tooltip: { hour: '12:00', powerMwp: 61.2, prPct: 78.4 } }),
    summ(t, 'weather', t.site, range, { tempC: 32, condition: 'Ít mây', humidityPct: 62, windMs: 3.2, windDir: 'ĐB', irradianceWm2: 728 }),
    summ(t, 'events.recent', t.site, range, [
      { at: '2025-01-20T05:36:00Z', tone: 'ok', title: 'Hệ thống hoạt động ổn định', text: 'Công suất đạt 61,2 MWp, PR 78,4%.' },
      { at: '2025-01-20T03:15:00Z', tone: 'warn', title: 'Nhiệt độ inverter cao', text: 'INV-02: 74 °C (ngưỡng cảnh báo 75 °C). Đang theo dõi.' },
      { at: '2025-01-20T01:57:00Z', tone: 'info', title: 'Kết nối lại thiết bị', text: 'INV-03 đã kết nối trở lại sau 2 phút mất kết nối.' },
      { at: '2025-01-19T22:32:00Z', tone: 'ok', title: 'Bắt đầu phát điện', text: 'Hệ thống bắt đầu phát điện lúc 05:32, công suất 0,6 MWp.' },
    ]),
  ]);
  beforeAll(async () => {
    await rows(C, 'D20');
    // org WITHOUT demo_now: rows for its real "today" exist but must never be served
    const today = new Date(Date.now() + 7 * 3_600_000).toISOString().slice(8, 10);
    await rows(B, `D${today}`);
  });

  it('demo org + org-now day + matching rows: only the authored figures are overridden and flagged', async () => {
    const d = (await sum(C, {}).expect(200)).body as SiteDaySummaryDto;
    expect(d.capacityKwp).toEqual({ value: 86240, authored: true });
    expect(d.power).toMatchObject({ value: 61200, previous: 58400, delta: 2800, deltaPct: 4.8, authored: true });
    expect(d.energy).toMatchObject({ value: 405800, deltaPct: 6.2, authored: true, deltaLabel: 'so với hôm qua' });
    expect(d.curve).toMatchObject({ authored: true, compareDate: '2025-01-19', totalKwh: 405800, deltaPct: 6.2 });
    expect(d.curve.points).toEqual([
      { at: '2025-01-20T04:00:00.000Z', label: '11:00', powerKw: 58000, prPercent: null },
      { at: '2025-01-20T05:00:00.000Z', label: '12:00', powerKw: 61200, prPercent: 78.4 },
    ]);
    expect(d.weather).toMatchObject({ temperatureC: 32, condition: 'Ít mây', humidityPercent: 62, windMs: 3.2, windDirection: 'ĐB', irradianceWm2: 728, simulated: true, authored: true });
    // domain figures stay domain
    expect(d.pr).toMatchObject({ percent: 85, previousPercent: 84, deltaPoints: 1, authored: false });
    expect(d.inverterTemp).toMatchObject({ meanC: 59.4, authored: false });
  });

  it('events: the authored 4 REPLACE the derived ones for the default day only (paged)', async () => {
    const r = (await http.get(`/api/v1/sites/${C.site}/events`).query({ pageSize: 3 }).set(bearer(C.token)).expect(200)).body as ListResponse<SiteEventDto, SiteEventsSummary>;
    expect(r.total).toBe(4);
    expect(r.summary?.authored).toBe(true);
    expect(r.items.map((e) => [e.type, e.severity, e.title, e.authored])).toEqual([
      ['stable', 'ok', 'Hệ thống hoạt động ổn định', true],
      ['temperature_high', 'warning', 'Nhiệt độ inverter cao', true],
      ['device_reconnected', 'info', 'Kết nối lại thiết bị', true],
    ]);
    expect(r.items[0].detail).toBe('Công suất đạt 61,2 MWp, PR 78,4%.');
    const multi = (await http.get(`/api/v1/sites/${C.site}/events`).query({ from: '2025-01-18T17:00:00.000Z', to: '2025-01-20T17:00:00.000Z' }).set(bearer(C.token)).expect(200)).body as ListResponse<SiteEventDto, SiteEventsSummary>;
    expect(multi.summary?.authored).toBe(false);
    expect(multi.items.every((e) => !e.authored)).toBe(true);
  });

  it('another day is domain data', async () => {
    const d = (await sum(C, { date: '2025-01-19' }).expect(200)).body as SiteDaySummaryDto;
    expect(d.capacityKwp.authored).toBe(false);
    expect([d.power.authored, d.energy.authored, d.curve.authored, d.weather?.authored]).toEqual([false, false, false, false]);
    expect(d.energy.deltaLabel).toBe('so với 18/01'); // authored label belongs to org-now only
    expect(d.energy.value).toBe(621);
    const e = (await http.get(`/api/v1/sites/${C.site}/events`).query({ date: '2025-01-19' }).set(bearer(C.token)).expect(200)).body as ListResponse<SiteEventDto, SiteEventsSummary>;
    expect(e.summary?.authored).toBe(false);
  });

  it('an org without demo_now gets domain data even with matching rows', async () => {
    const d = (await sum(B, {}).expect(200)).body as SiteDaySummaryDto;
    expect([d.capacityKwp.value, d.capacityKwp.authored, d.power.authored, d.energy.authored, d.curve.authored, d.weather?.authored ?? false]).toEqual([100, false, false, false, false, false]);
    const e = (await http.get(`/api/v1/sites/${B.site}/events`).set(bearer(B.token)).expect(200)).body as ListResponse<SiteEventDto, SiteEventsSummary>;
    expect(e.summary?.authored).toBe(false);
  });

  it('rows of another org or another site are never served', async () => {
    await ds.query('UPDATE demo_screen_summaries SET scope_key = $1 WHERE organization_id = $2 AND metric_key = $3', [String(Number(C.site) + 100000), C.org, 'site.header.capacityKwp']);
    const d = (await sum(C, {}).expect(200)).body as SiteDaySummaryDto;
    expect(d.capacityKwp).toEqual({ value: 100, authored: false });
    expect(d.power.authored).toBe(true);
  });
});

describe('event labels use the inverter code, not the vendor serial (#157)', () => {
  it('a gateway-style serial (no INV-nn suffix) still reads INV-02 in the temperature event', async () => {
    const dev = (await ds.query('SELECT id, serial FROM devices WHERE site_id = $1 AND type = \'inverter\' ORDER BY id LIMIT 2', [E.site]))[1] as { id: string; serial: string }; // E's own rows only
    await ds.query('UPDATE devices SET serial = $1 WHERE id = $2', ['E2E-GW-0002', dev.id]);
    const all = (await http.get(`/api/v1/sites/${E.site}/events`).query({ page: 1, pageSize: 50 }).set(bearer(E.token)).expect(200)).body as ListResponse<SiteEventDto>;
    const hot = all.items.filter((e) => e.type === 'temperature_high').map((e) => e.detail);
    expect(hot.some((d) => d.startsWith('INV-02:'))).toBe(true);
    expect(hot.some((d) => d.includes('GW-0002'))).toBe(false);
  });
});

describe('events paging never drops events', () => {
  it('13 events in one day: pages of 5 -> 5/5/3, total 13, newest first, no truncation', async () => {
    const get = async (page: number) => (await http.get(`/api/v1/sites/${E.site}/events`).query({ page, pageSize: 5 }).set(bearer(E.token)).expect(200)).body as ListResponse<SiteEventDto>;
    const [p1, p2, p3] = [await get(1), await get(2), await get(3)];
    expect([p1.total, p1.items.length, p2.items.length, p3.items.length]).toEqual([13, 5, 5, 3]);
    const all = [...p1.items, ...p2.items, ...p3.items];
    expect(all.filter((e) => e.type === 'temperature_high')).toHaveLength(12);
    expect(all.filter((e) => e.type === 'generation_start')).toHaveLength(1);
    expect(new Set(all.map((e) => e.detail)).size).toBe(13); // no duplicates across pages
    expect((await get(4)).items).toHaveLength(0);
  });
});

describe('malformed authored rows fall back to domain data (200, authored:false)', () => {
  const put = (key: string, value: unknown) => ds.query(
    "INSERT INTO demo_screen_summaries (organization_id, screen, metric_key, scope_key, range_key, value) VALUES ($1, 'monitoring', $2, $3, 'D20', $4) ON CONFLICT (organization_id, screen, metric_key, scope_key, range_key) DO UPDATE SET value = EXCLUDED.value", [F.org, key, F.site, JSON.stringify(value)]);
  it('S8 {} / bad hour string, S10 [null] / {}, S7 / S9 / S6 wrong types', async () => {
    await put('curve.day', {});
    await put('events.recent', [null]);
    await put('kpi.today', { powerMwp: 'x' });
    await put('weather', []);
    await put('site.header.capacityKwp', { capacityKwp: -1 });
    let d = (await sum(F, {}).expect(200)).body as SiteDaySummaryDto;
    expect([d.curve.authored, d.power.authored, d.energy.authored, d.weather?.authored, d.capacityKwp.authored]).toEqual([false, false, false, false, false]);
    expect(d.energy.value).toBe(25.5);
    let e = (await http.get(`/api/v1/sites/${F.site}/events`).set(bearer(F.token)).expect(200)).body as ListResponse<SiteEventDto, SiteEventsSummary>;
    expect(e.summary?.authored).toBe(false);
    expect(e.total).toBe(3);
    await put('curve.day', { hours: ['99:xx'], values: [1], totalMwh: 1, deltaPct: 1, compareDate: '2025-01-19' });
    await put('events.recent', {});
    d = (await sum(F, {}).expect(200)).body as SiteDaySummaryDto;
    expect(d.curve.authored).toBe(false);
    e = (await http.get(`/api/v1/sites/${F.site}/events`).set(bearer(F.token)).expect(200)).body as ListResponse<SiteEventDto, SiteEventsSummary>;
    expect([e.summary?.authored, e.total]).toEqual([false, 3]);
  });
});

describe('scalar string authored value', () => {
  it('an S8 row whose JSON value is a scalar string -> 200, domain data, authored:false', async () => {
    await ds.query("INSERT INTO demo_screen_summaries (organization_id, screen, metric_key, scope_key, range_key, value) VALUES ($1, 'monitoring', 'curve.day', $2, 'D20', $3) ON CONFLICT (organization_id, screen, metric_key, scope_key, range_key) DO UPDATE SET value = EXCLUDED.value", [F.org, F.site, JSON.stringify('oops')]);
    const d = (await sum(F, {}).expect(200)).body as SiteDaySummaryDto;
    expect(d.curve.authored).toBe(false);
    expect(d.energy.value).toBe(25.5);
  });
});
