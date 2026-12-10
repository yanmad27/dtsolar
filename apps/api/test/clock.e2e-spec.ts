import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module';
import { setupApp } from '../src/app.setup';
import { loadEnv } from '../src/config/env';
import { AppConfig } from '../src/config/config.module';
import { Clock } from '../src/core/clock';
import { AlertDetectionService } from '../src/modules/alerts/alert-detection.service';
import { TelemetryProcessor } from '../src/modules/telemetry/telemetry.processor';
import { bearer } from './helpers';

loadEnv();
/** Real Clock (no override): an org with demo_now sees the frozen instant everywhere; others see real time. */
const DEMO_NOW = '2025-01-20T05:45:00.000Z'; // 20/01/2025 12:45 UTC+7
let app: INestApplication;
let http: ReturnType<typeof request>;
let ds: DataSource;
const created: string[] = [];
const uniq = () => `CK${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`.toUpperCase();

interface Tenant { token: string; org: string; site: string }
async function mk(demoNow: string | null): Promise<Tenant> {
  const code = uniq(); created.push(code);
  const token = (await http.post('/api/v1/auth/signup').send({ organizationName: 'Công ty đồng hồ', organizationCode: code, fullName: 'Chủ', email: 'o@ck.vn', password: 'matkhau123' }).expect(201)).body.accessToken as string;
  const org = String((await ds.query('SELECT id FROM organizations WHERE code = ?', [code]))[0].id);
  if (demoNow) await ds.query('UPDATE organizations SET demo_now = ? WHERE id = ?', [demoNow.slice(0, 19).replace('T', ' '), org]);
  const customer = (await http.post('/api/v1/customers').set(bearer(token)).send({ name: 'KH', contactName: 'Ba', phone: '0901234567' }).expect(201)).body.id as string;
  const site = (await http.post('/api/v1/sites').set(bearer(token)).send({
    customerId: customer, name: 'Site CK', capacityKwp: 300, connectorVendor: 'growatt', simulationProfile: 'output_drop',
    devices: [{ type: 'inverter', vendor: 'growatt', serial: `SN-${Math.random().toString(36).slice(2, 10)}`, ratedKw: 100 }],
  }).expect(201)).body.id as string;
  return { token, org, site };
}

let anchored: Tenant;
let plain: Tenant;

beforeAll(async () => {
  const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
  app = mod.createNestApplication();
  setupApp(app);
  await app.listen(0, '127.0.0.1');
  ds = app.get(DataSource);
  http = request(app.getHttpServer());
  anchored = await mk(null);
  await ds.query('UPDATE organizations SET demo_now = ? WHERE id = ?', ['2025-01-20 05:45:00', anchored.org]);
  plain = await mk(null);
}, 120000);

afterAll(async () => {
  for (const code of created) {
    const org = '(SELECT id FROM organizations WHERE code = ?)';
    for (const t of ['ticket_events', 'tickets', 'ticket_sequences', 'alert_analyses', 'alerts', 'telemetry_samples', 'site_weather_samples', 'telemetry_daily', 'telemetry_device_daily', 'site_simulations', 'devices', 'sites', 'customers', 'refresh_tokens', 'refresh_token_families', 'files', 'users', 'roles']) {
      await ds.query(`DELETE FROM ${t} WHERE organization_id = ${org}`, [code]).catch(() => undefined);
    }
    await ds.query('DELETE FROM organizations WHERE code = ?', [code]).catch(() => undefined);
  }
  await app?.close();
});

describe('Clock (unit)', () => {
  it('demo org: frozen instant, re-reading does not advance; non-demo and no-org: real time', async () => {
    const clock = app.get(Clock);
    const a = await clock.now(anchored.org);
    expect(a.toISOString()).toBe(DEMO_NOW);
    await new Promise((r) => setTimeout(r, 20));
    expect((await clock.now(anchored.org)).toISOString()).toBe(DEMO_NOW);
    expect(Math.abs((await clock.now(plain.org)).getTime() - Date.now())).toBeLessThan(5000);
    expect(Math.abs((await clock.now()).getTime() - Date.now())).toBeLessThan(5000);
    expect(Math.abs((await clock.now('abc')).getTime() - Date.now())).toBeLessThan(5000);
  });
});

describe('Clock.snapshotNow (#183)', () => {
  it('demo org: the frozen instant, same as now()', async () => {
    expect((await app.get(Clock).snapshotNow(anchored.org)).toISOString()).toBe(DEMO_NOW);
  });
  it('rounds the DB microsecond clock UP to the ms, with second/day rollover (stubbed DB time)', async () => {
    const at = async (s: string, us: number) => new Clock().snapshotNow(undefined, { query: async () => [{ s, us }] } as never).then((d) => d.toISOString());
    const sec = '2026-03-04T05:06:07';
    expect(await at(sec, 0)).toBe('2026-03-04T05:06:07.000Z');
    expect(await at(sec, 1)).toBe('2026-03-04T05:06:07.001Z'); // 1 us -> next ms, never truncated down
    expect(await at(sec, 999)).toBe('2026-03-04T05:06:07.001Z');
    expect(await at(sec, 1000)).toBe('2026-03-04T05:06:07.001Z'); // exact ms stays
    expect(await at(sec, 1001)).toBe('2026-03-04T05:06:07.002Z');
    expect(await at(sec, 999999)).toBe('2026-03-04T05:06:08.000Z'); // second rollover
    expect(await at('2026-12-31T23:59:59', 999999)).toBe('2027-01-01T00:00:00.000Z'); // day + year rollover
    expect(await at('2026-02-28T23:59:59', 999500)).toBe('2026-03-01T00:00:00.000Z'); // month rollover
  });
  it('real-clock org: DB UTC time rounded UP to the ms, so every row the DB already stamped is <= the cutoff', async () => {
    const clock = app.get(Clock);
    for (let i = 0; i < 5; i++) {
      await http.post('/api/v1/customers').set(bearer(plain.token)).send({ name: `KH snap ${i}`, contactName: 'Ba', phone: '0901234567' }).expect(201);
      const cutoff = await clock.snapshotNow(plain.org);
      const late = await ds.query('SELECT COUNT(*) n FROM customers WHERE organization_id = ? AND created_at > ?', [plain.org, cutoff]);
      expect(Number(late[0].n)).toBe(0);
    }
    const [db] = await ds.query("SELECT DATE_FORMAT(UTC_TIMESTAMP(6), '%Y-%m-%dT%H:%i:%s.%fZ') AS t");
    expect(Math.abs((await clock.snapshotNow(plain.org)).getTime() - Date.parse(db.t))).toBeLessThan(5000);
    const a = await clock.snapshotNow(); // no org: DB time as well
    expect(Math.abs(a.getTime() - Date.parse(db.t))).toBeLessThan(5000);
  });
});

describe('per-org clock through the API', () => {
  it('/auth/me: orgNow = demo_now for the anchored org, real time otherwise', async () => {
    const a = (await http.get('/api/v1/auth/me').set(bearer(anchored.token)).expect(200)).body;
    expect(a.orgNow).toBe(DEMO_NOW);
    const p = (await http.get('/api/v1/auth/me').set(bearer(plain.token)).expect(200)).body;
    expect(Math.abs(Date.parse(p.orgNow) - Date.now())).toBeLessThan(5000);
    expect(a.demoNow).toBe(DEMO_NOW);
    expect(p.demoNow).toBeNull();
  });

  it('telemetry simulate + monitoring + dashboard use the frozen day (20/01/2025); the plain org uses today', async () => {
    const sim = (await http.post(`/api/v1/sites/${anchored.site}/telemetry/simulate`).set(bearer(anchored.token)).send({}).expect((r) => { if (![200, 202].includes(r.status)) throw new Error(String(r.status)); })).body;
    expect(sim.to).toBe('2025-01-20');
    const mon = (await http.get(`/api/v1/sites/${anchored.site}/monitoring?range=day`).set(bearer(anchored.token)).expect(200)).body;
    expect(mon.today).toBe('2025-01-20');
    const dash = (await http.get('/api/v1/dashboard').set(bearer(anchored.token)).expect(200)).body;
    expect(dash.today).toBe('2025-01-20');
    const realToday = new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 10);
    expect((await http.get(`/api/v1/sites/${plain.site}/monitoring?range=day`).set(bearer(plain.token)).expect(200)).body.today).toBe(realToday);
    expect((await http.get('/api/v1/dashboard').set(bearer(plain.token)).expect(200)).body.today).toBe(realToday);
  });

  it('detection evaluates at demo_now; ticket code carries the demo day and KPIs count from it', async () => {
    const det = (await http.post(`/api/v1/sites/${anchored.site}/detect`).set(bearer(anchored.token)).expect(200)).body;
    expect(det.evaluatedAt).toBe(DEMO_NOW);
    const t = (await http.post('/api/v1/tickets').set(bearer(anchored.token)).send({ siteId: anchored.site, title: 'Kiểm tra' }).expect(201)).body;
    expect(t.code).toBe('BT-250120-0001');
    const tp = (await http.post('/api/v1/tickets').set(bearer(plain.token)).send({ siteId: plain.site, title: 'Kiểm tra' }).expect(201)).body;
    const realDay = new Date(Date.now() + 7 * 3_600_000).toISOString().slice(2, 10).replace(/-/g, '');
    expect(tp.code).toBe(`BT-${realDay}-0001`);
    expect((await http.get('/api/v1/dashboard').set(bearer(anchored.token)).expect(200)).body.tickets.open).toBe(1);
  });

  it('the refresh job resolves each site\'s org clock: anchored org stops at demo_now, a real-time org in the same run does not', async () => {
    await new TelemetryProcessor(app.get(AppConfig), ds, app.get(Clock)).refreshAll(undefined, [anchored.org, plain.org]);
    const max = async (org: string) => Date.parse((await ds.query('SELECT DATE_FORMAT(MAX(recorded_at), \'%Y-%m-%dT%H:%i:%s.000Z\') m FROM telemetry_samples WHERE organization_id = ?', [org]))[0].m);
    expect(await max(anchored.org)).toBeLessThanOrEqual(Date.parse(DEMO_NOW));
    expect(await max(anchored.org)).toBeGreaterThan(Date.parse(DEMO_NOW) - 3_600_000);
    expect(await max(plain.org)).toBeGreaterThan(Date.parse(DEMO_NOW) + 86_400_000); // real time (daylight samples only, so no tighter bound)
    expect(await max(plain.org)).toBeLessThanOrEqual(Date.now());
  });

  it('detection cooldown is a wall-clock throttle: it expires for a frozen org although org time never moves', async () => {
    const det = app.get(AlertDetectionService);
    let wall = Date.now();
    det.cooldownMs = 30_000; det.wall = () => wall;
    try {
      await ds.query('DELETE FROM alerts WHERE organization_id = ?', [anchored.org]);
      const first = (await http.post(`/api/v1/sites/${anchored.site}/detect`).set(bearer(anchored.token)).expect(200)).body;
      expect(first.evaluatedAt).toBe(DEMO_NOW);
      wall += 10_000;
      expect((await http.post(`/api/v1/sites/${anchored.site}/detect`).set(bearer(anchored.token)).expect(200)).body.cooldown).toBe(true);
      wall += 21_000;
      const after = (await http.post(`/api/v1/sites/${anchored.site}/detect`).set(bearer(anchored.token)).expect(200)).body;
      expect(after.cooldown).toBeUndefined();
      expect(after.evaluatedAt).toBe(DEMO_NOW); // evaluation timestamp is still org time
    } finally { det.cooldownMs = 30_000; det.wall = () => Date.now(); }
  });

  it('customers "last 7 days" uses the org day window [14/01 00:00, 21/01 00:00) UTC+7, capped at org now', async () => {
    const mkc = async (iso: string) => {
      const id = (await http.post('/api/v1/customers').set(bearer(anchored.token)).send({ name: `KH ${iso}`, contactName: 'Ba', phone: '0901234567' }).expect(201)).body.id as string;
      await ds.query('UPDATE customers SET created_at = ? WHERE id = ?', [iso.slice(0, 19).replace('T', ' '), id]);
    };
    await mkc('2025-01-13T16:59:59Z'); // 23:59:59 on 13/01 VN: out
    await mkc('2025-01-13T17:00:00Z'); // 00:00 on 14/01 VN: in
    await mkc('2025-01-20T05:45:00Z'); // exactly the org's now (12:45 VN): in
    await mkc('2025-01-20T05:45:01Z'); // later the same VN day but after org now: out (counts are capped at as_of)
    await mkc('2025-01-20T17:00:00Z'); // 00:00 on 21/01 VN: out
    const r = (await http.get('/api/v1/customers').set(bearer(anchored.token)).expect(200)).body;
    expect(r.summary.newLast7Days.total).toBe(2); // the real-time customer made at signup is after the anchored window
  });

  it('ticket KPIs follow the org day: overdue is due < 20/01, completedThisWeek starts Monday 20/01 00:00 UTC+7', async () => {
    const mk1 = async (extra: object) => (await http.post('/api/v1/tickets').set(bearer(anchored.token)).send({ siteId: anchored.site, title: 'KPI', ...extra }).expect(201)).body.id as string;
    await mk1({ dueDate: '2025-01-19' }); // overdue
    await mk1({ dueDate: '2025-01-20' }); // due today: not overdue
    const before = (await http.get('/api/v1/dashboard').set(bearer(anchored.token)).expect(200)).body.tickets;
    expect(before.overdue).toBe(1);
    const done = async (at: string) => { const id = await mk1({}); await ds.query("UPDATE tickets SET status = 'hoan_thanh', completed_at = ? WHERE id = ?", [at, id]); };
    await done('2025-01-19 16:59:59'); // Sunday 23:59:59 VN: last week
    await done('2025-01-19 17:00:00'); // Monday 00:00 VN: this week
    expect((await http.get('/api/v1/dashboard').set(bearer(anchored.token)).expect(200)).body.tickets.completedThisWeek).toBe(1);
  });
});
