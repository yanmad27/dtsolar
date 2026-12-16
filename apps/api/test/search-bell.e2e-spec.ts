import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import bcrypt from 'bcryptjs';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { RoleCode, type AlertSeenResponse, type NotificationsResponse, type SearchResponse } from '@dt/shared';
import { AppModule } from '../src/app.module';
import { setupApp } from '../src/app.setup';
import { loadEnv } from '../src/config/env';
import { bearer } from './helpers';

loadEnv();
let app: INestApplication;
let http: ReturnType<typeof request>;
let ds: DataSource;
const created: string[] = [];
const uniq = () => `SB${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`.toUpperCase();
const KEY = `zq${Math.random().toString(36).slice(2, 7)}`; // unique needle shared by A and B rows

interface Tenant { code: string; token: string; org: string; customer: string; site: string; device: string }
async function signup(): Promise<Tenant> {
  const code = uniq(); created.push(code);
  const res = await http.post('/api/v1/auth/signup').send({ organizationName: 'Công ty TK', organizationCode: code, fullName: 'Chủ', email: 'o@tk.vn', password: 'matkhau123' }).expect(201);
  const token = res.body.accessToken as string;
  const org = String((await ds.query('SELECT id FROM organizations WHERE code = $1', [code]))[0].id);
  return { code, token, org, customer: '', site: '', device: '' };
}
const mkCustomer = async (t: Tenant, name: string) => (await http.post('/api/v1/customers').set(bearer(t.token)).send({ name }).expect(201)).body.id as string;
const mkSite = async (t: Tenant, name: string, serial: string) => {
  const res = await http.post('/api/v1/sites').set(bearer(t.token)).send({ customerId: t.customer, name, capacityKwp: 100, connectorVendor: 'growatt', devices: [{ type: 'inverter', vendor: 'growatt', serial, ratedKw: 50 }] }).expect(201);
  return res.body as { id: string; devices: { id: string }[] };
};
let seq = 0;
async function mkAlert(t: Tenant, minutesAgo: number): Promise<string> {
  seq += 1;
  const r = await ds.query(
    "INSERT INTO alerts (organization_id, site_id, device_id, type, severity, status, title, description, window_date, window_end, detected_at, last_detected_at, drop_pct, baseline_value, current_value, unit, threshold_pct, expected_slots, current_slots, baseline_days, simulated) VALUES ($1, $2, $3, 'output_drop', 'cao', 'mo', 'T', 'D', DATE '2026-01-01' + $4::int, '2026-06-10 03:00:00', TIMESTAMPTZ '2026-06-10 02:00:00' - $5::int * INTERVAL '1 minute', '2026-06-10 02:00:00', 20, 100, 80, 'kWh', 15, 53, 53, 7, true) RETURNING id",
    [t.org, t.site, t.device, seq, minutesAgo],
  );
  return String(r[0].id);
}
async function mkUser(t: Tenant, role: RoleCode): Promise<string> {
  const email = `${role.toLowerCase()}-${Math.random().toString(36).slice(2, 8)}@tk.vn`;
  const [r] = await ds.query('SELECT id FROM roles WHERE organization_id = $1 AND code = $2', [t.org, role]);
  await ds.query('INSERT INTO users (organization_id, email, password_hash, full_name, role_id, is_active) VALUES ($1, $2, $3, $4, $5, true)', [t.org, email, await bcrypt.hash('demo123', 4), email, r.id]);
  const res = await http.post('/api/v1/auth/login').send({ organizationCode: t.code, email, password: 'demo123' }).expect(200);
  return res.body.accessToken as string;
}
const search = (t: string, q: string) => http.get('/api/v1/search').query({ q }).set(bearer(t));
const bell = async (t: string) => (await http.get('/api/v1/notifications').set(bearer(t)).expect(200)).body as NotificationsResponse;

let A: Tenant;
let B: Tenant;
let managerA: string;
let viewerA: string;
const alertsA: string[] = [];
let alertB: string;

beforeAll(async () => {
  process.env.AUTH_THROTTLE_LIMIT = '1000';
  const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
  app = mod.createNestApplication();
  setupApp(app);
  await app.init();
  await app.listen(0, '127.0.0.1'); // #112: loopback-only, see test/env.ts
  ds = app.get(DataSource);
  http = request(app.getHttpServer());
  A = await signup(); B = await signup();
  A.customer = await mkCustomer(A, `Khách ${KEY} A0`);
  B.customer = await mkCustomer(B, `Khách ${KEY} B`);
  for (let i = 1; i <= 6; i++) await mkCustomer(A, `Khách ${KEY} A${i}`);
  const sa = await mkSite(A, `Site ${KEY} A`, `SN-${KEY}-A`.toUpperCase());
  A.site = sa.id; A.device = sa.devices[0].id;
  for (let i = 1; i <= 6; i++) await mkSite(A, `Site ${KEY} extra${i}`, `SN-${KEY}-X${i}`.toUpperCase());
  const sb = await mkSite(B, `Site ${KEY} B`, `SN-${KEY}-B`.toUpperCase());
  B.site = sb.id; B.device = sb.devices[0].id;
  for (let i = 1; i <= 6; i++) await http.post('/api/v1/tickets').set(bearer(A.token)).send({ siteId: A.site, title: `Sự cố ${KEY} ${i}` }).expect(201);
  await http.post('/api/v1/tickets').set(bearer(B.token)).send({ siteId: B.site, title: `Sự cố ${KEY} B` }).expect(201);
  for (let i = 0; i < 7; i++) alertsA.push(await mkAlert(A, i)); // alertsA[0] is the newest
  alertB = await mkAlert(B, 0);
  managerA = await mkUser(A, RoleCode.MANAGER);
  viewerA = await mkUser(A, RoleCode.VIEWER);
}, 180000);

afterAll(async () => {
  for (const code of created) {
    const org = '(SELECT id FROM organizations WHERE code = $1)';
    for (const t of ['alert_seen_states', 'ticket_events', 'tickets', 'ticket_sequences', 'alert_analyses', 'alerts', 'telemetry_samples', 'site_weather_samples', 'telemetry_daily', 'telemetry_device_daily', 'site_simulations', 'devices', 'sites', 'customers', 'refresh_tokens', 'refresh_token_families', 'files', 'users', 'roles']) {
      await ds.query(`DELETE FROM ${t} WHERE organization_id = ${org}`, [code]).catch(() => undefined);
    }
    await ds.query('DELETE FROM organizations WHERE code = $1', [code]).catch(() => undefined);
  }
  await app?.close();
});

describe('GET /search', () => {
  it('requires authentication', async () => { await http.get('/api/v1/search').query({ q: 'ab' }).expect(401); });

  it('is org-scoped: the other org matching rows never appear', async () => {
    const r = (await search(B.token, KEY).expect(200)).body as SearchResponse;
    expect(r.customers).toHaveLength(1);
    expect(r.customers[0].label).toBe(`Khách ${KEY} B`);
    expect(r.sites.map((s) => s.label)).toEqual([`Site ${KEY} B`]);
    expect(r.devices.map((d) => d.label)).toEqual([`SN-${KEY}-B`.toUpperCase()]);
    expect(r.tickets).toHaveLength(1);
    expect(JSON.stringify(r)).not.toContain(`/sites/${A.site}/`);
  });

  it('caps each section at 5 and returns id / label / sublabel / href per row', async () => {
    const r = (await search(A.token, KEY).expect(200)).body as SearchResponse;
    for (const k of ['customers', 'sites', 'devices', 'tickets'] as const) expect(r[k]).toHaveLength(5);
    const site = (await search(A.token, `Site ${KEY} A`).expect(200)).body as SearchResponse;
    const hit = site.sites[0];
    expect(hit).toEqual({ id: A.site, label: `Site ${KEY} A`, sublabel: null, href: `/sites/${A.site}/monitoring`, draft: false });
    const dev = (await search(A.token, `SN-${KEY}-A`).expect(200)).body as SearchResponse;
    expect(dev.devices[0]).toMatchObject({ id: A.device, label: `SN-${KEY}-A`.toUpperCase(), href: `/sites/${A.site}/monitoring` });
    const cust = (await search(A.token, `${KEY} A0`).expect(200)).body as SearchResponse;
    expect(cust.customers[0]).toMatchObject({ id: A.customer, href: `/customers/${A.customer}` });
    const tk = (await search(A.token, `${KEY} 1`).expect(200)).body as SearchResponse;
    expect(tk.tickets[0].href).toBe(`/maintenance?ticket=${tk.tickets[0].id}`);
    expect(tk.tickets[0].id).toMatch(/^\d+$/);
  });

  it('rejects queries shorter than 2 characters (after trimming) with 400; 2 characters work; % is literal', async () => {
    await search(A.token, 'a').expect(400);
    await search(A.token, '  a ').expect(400);
    await http.get('/api/v1/search').set(bearer(A.token)).expect(400);
    await search(A.token, 'zz').expect(200);
    const r = (await search(A.token, '%%').expect(200)).body as SearchResponse;
    expect(r.customers).toHaveLength(0);
  });

  it('includes only the sections the caller may read', async () => {
    await ds.query("UPDATE roles SET permissions = JSON_ARRAY('tickets:read', 'sites:read', 'dashboard:read') WHERE organization_id = $1 AND code = $2", [A.org, RoleCode.VIEWER]);
    const limited = await http.post('/api/v1/auth/login').send({ organizationCode: A.code, email: (await ds.query('SELECT email FROM users WHERE organization_id = $1 AND role_id = (SELECT id FROM roles WHERE organization_id = $2 AND code = $3) LIMIT 1', [A.org, A.org, RoleCode.VIEWER]))[0].email, password: 'demo123' }).expect(200);
    const r = (await search(limited.body.accessToken, KEY).expect(200)).body as SearchResponse;
    expect(r.customers).toEqual([]);
    expect(r.devices).toEqual([]);
    expect(r.sites).toHaveLength(5);
    expect(r.tickets).toHaveLength(5);
    expect(viewerA).toBeTruthy();
  });
});

describe('notifications bell', () => {
  it('lists the latest 5 open alerts, counts all unseen, org-scoped', async () => {
    const r = await bell(A.token);
    expect(r.unseenCount).toBe(7);
    expect(r.items.map((i) => i.id)).toEqual(alertsA.slice(0, 5));
    expect(r.items.every((i) => !i.seen && i.href === '/alerts-analysis')).toBe(true);
    expect((await bell(B.token)).items.map((i) => i.id)).toEqual([alertB]);
    await http.get('/api/v1/notifications').expect(401);
  });

  it('POST /alerts/:id/seen drops the count, is idempotent and per user', async () => {
    const before = await bell(managerA);
    expect(before.unseenCount).toBe(7);
    const res = (await http.post(`/api/v1/alerts/${alertsA[0]}/seen`).set(bearer(managerA)).expect(200)).body as AlertSeenResponse;
    expect(res).toMatchObject({ id: alertsA[0], seen: true, unseenCount: 6 });
    await http.post(`/api/v1/alerts/${alertsA[0]}/seen`).set(bearer(managerA)).expect(200);
    const mine = await bell(managerA);
    expect(mine.unseenCount).toBe(6);
    expect(mine.items.find((i) => i.id === alertsA[0])?.seen).toBe(true);
    const owner = await bell(A.token);
    expect(owner.unseenCount).toBe(7);
    expect(owner.items.find((i) => i.id === alertsA[0])?.seen).toBe(false);
    expect(Number((await ds.query('SELECT COUNT(*) n FROM alert_seen_states WHERE alert_id = $1', [alertsA[0]]))[0].n)).toBe(1);
  });

  it('a cross-tenant or unknown alert id is 404 and leaves no seen row', async () => {
    await http.post(`/api/v1/alerts/${alertB}/seen`).set(bearer(A.token)).expect(404);
    await http.post('/api/v1/alerts/999999999/seen').set(bearer(A.token)).expect(404);
    await http.post('/api/v1/alerts/abc/seen').set(bearer(A.token)).expect(404);
    expect(Number((await ds.query('SELECT COUNT(*) n FROM alert_seen_states WHERE alert_id = $1', [alertB]))[0].n)).toBe(0);
    expect((await bell(B.token)).unseenCount).toBe(1);
  });

  it('closed alerts are not counted', async () => {
    await ds.query("UPDATE alerts SET status = 'da_xu_ly' WHERE id = $1", [alertsA[6]]);
    expect((await bell(A.token)).unseenCount).toBe(6);
  });
});

describe('hardening', () => {
  it('alerts on a soft-deleted site disappear from the bell and cannot be marked seen', async () => {
    const C = await signup();
    C.customer = await mkCustomer(C, 'Khách xóa');
    const s = await mkSite(C, 'Site sẽ xóa', `SN-DEL-${KEY}`.toUpperCase());
    C.site = s.id; C.device = s.devices[0].id;
    const keep = await mkAlert(C, 0);
    const gone = await mkAlert(C, 1);
    expect((await bell(C.token)).unseenCount).toBe(2);
    const s2 = await mkSite(C, 'Site giữ', `SN-KEEP-${KEY}`.toUpperCase());
    await ds.query('UPDATE alerts SET site_id = $1, device_id = $2 WHERE id = $3', [s2.id, s2.devices[0].id, keep]);
    await http.delete(`/api/v1/sites/${C.site}`).set(bearer(C.token)).expect(204);
    const r = await bell(C.token);
    expect(r.unseenCount).toBe(1);
    expect(r.items.map((i) => i.id)).toEqual([keep]);
    await http.post(`/api/v1/alerts/${gone}/seen`).set(bearer(C.token)).expect(404);
  });

  it('matches `_` and `\\` literally', async () => {
    const tag = `lit${Math.random().toString(36).slice(2, 6)}`;
    await mkCustomer(A, `${tag}_x`);
    await mkCustomer(A, `${tag}\\y`);
    await mkCustomer(A, `${tag}Zx`);
    const us = (await search(A.token, `${tag}_x`).expect(200)).body as SearchResponse;
    expect(us.customers.map((c) => c.label)).toEqual([`${tag}_x`]);
    const bs = (await search(A.token, `${tag}\\y`).expect(200)).body as SearchResponse;
    expect(bs.customers.map((c) => c.label)).toEqual([`${tag}\\y`]);
  });

  it('403 without alerts:read on the bell and on seen', async () => {
    await ds.query("UPDATE roles SET permissions = JSON_ARRAY('dashboard:read') WHERE organization_id = $1 AND code = $2", [A.org, RoleCode.VIEWER]);
    const email = (await ds.query('SELECT u.email e FROM users u JOIN roles r ON r.id = u.role_id WHERE u.organization_id = $1 AND r.code = $2 LIMIT 1', [A.org, RoleCode.VIEWER]))[0].e;
    const t = (await http.post('/api/v1/auth/login').send({ organizationCode: A.code, email, password: 'demo123' }).expect(200)).body.accessToken as string;
    await http.get('/api/v1/notifications').set(bearer(t)).expect(403);
    await http.post(`/api/v1/alerts/${alertsA[1]}/seen`).set(bearer(t)).expect(403);
  });

  it('finds a device by model, sublabel carries the site name', async () => {
    await ds.query('UPDATE devices SET model = $1 WHERE id = $2', [`MOD-${KEY}`, A.device]);
    const r = (await search(A.token, `MOD-${KEY}`).expect(200)).body as SearchResponse;
    expect(r.devices).toHaveLength(1);
    expect(r.devices[0]).toMatchObject({ id: A.device, sublabel: `MOD-${KEY} · Site ${KEY} A` });
  });

  it('a draft site (and its device) stays in the results with draft: true', async () => {
    const res = await http.post('/api/v1/sites').set(bearer(A.token)).send({ customerId: A.customer, name: `Nháp ${KEY}`, status: 'ban_nhap', devices: [{ type: 'inverter', vendor: 'growatt', serial: `SN-DRAFT-${KEY}`.toUpperCase() }] }).expect(201);
    const r = (await search(A.token, `${KEY}`).query({ q: `Nháp ${KEY}` }).expect(200)).body as SearchResponse;
    expect(r.sites).toEqual([{ id: res.body.id, label: `Nháp ${KEY}`, sublabel: null, href: `/sites/${res.body.id}/monitoring`, draft: true }]);
    const d = (await search(A.token, `SN-DRAFT-${KEY}`).expect(200)).body as SearchResponse;
    expect(d.devices).toHaveLength(1);
    expect(d.devices[0]).toMatchObject({ draft: true, href: `/sites/${res.body.id}/monitoring` });
    expect(r.customers.every((c) => c.draft === false)).toBe(true);
  });
});
