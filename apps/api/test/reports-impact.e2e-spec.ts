import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module';
import { setupApp } from '../src/app.setup';
import { loadEnv } from '../src/config/env';
import { bearer, loginToken } from './helpers';

loadEnv();
const DEMO_NOW = '2025-01-20 05:45:00'; // 20/01/2025 12:45 UTC+7 -> default window = 30 VN days 22/12/2024..20/01/2025
let app: INestApplication;
let http: ReturnType<typeof request>;
let ds: DataSource;
const created: string[] = [];
const uniq = () => `IM${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`.toUpperCase();
interface Tenant { token: string; org: string; customer: string; site: string }

async function mk(demoNow: string | null, withSite: boolean): Promise<Tenant> {
  const code = uniq(); created.push(code);
  const token = (await http.post('/api/v1/auth/signup').send({ organizationName: 'Công ty tác động', organizationCode: code, fullName: 'Chủ', email: 'o@im.vn', password: 'matkhau123' }).expect(201)).body.accessToken as string;
  const org = String((await ds.query('SELECT id FROM organizations WHERE code = $1', [code]))[0].id);
  if (demoNow) await ds.query('UPDATE organizations SET demo_now = $1 WHERE id = $2', [demoNow, org]);
  let customer = ''; let site = '';
  if (withSite) {
    customer = (await http.post('/api/v1/customers').set(bearer(token)).send({ name: 'KH 1', contactName: 'Ba', phone: '0901234567' }).expect(201)).body.id as string;
    site = (await http.post('/api/v1/sites').set(bearer(token)).send({ customerId: customer, name: 'Site 1', capacityKwp: 300, connectorVendor: 'growatt', simulationProfile: 'output_drop', devices: [{ type: 'inverter', vendor: 'growatt', serial: `SN-${Math.random().toString(36).slice(2, 10)}`, ratedKw: 100 }] }).expect(201)).body.id as string;
    await ds.query('UPDATE sites SET created_at = $1 WHERE id = $2', ['2024-12-21 17:00:00', site]); // = window start (VN midnight)
  }
  return { token, org, customer, site };
}
const impact = async (t: Tenant, qs = '') => (await http.get(`/api/v1/reports/impact${qs}`).set(bearer(t.token)).expect(200)).body;

let A: Tenant; let B: Tenant; let E: Tenant;
beforeAll(async () => {
  const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
  app = mod.createNestApplication(); setupApp(app); await app.listen(0, '127.0.0.1');
  ds = app.get(DataSource); http = request(app.getHttpServer());
  A = await mk(DEMO_NOW, true); B = await mk(DEMO_NOW, true); E = await mk(DEMO_NOW, false);
  // A: second site (other vendor, 05/01), a draft (ignored), a site created after the window (ignored)
  // Site 1 (API-created) stays simulated. Site 2: real vendor site created mid-window (10 days active). Stopped real site (counts managed, no days/platform). Draft ignored; Late (vendor, after demo_now) counts as managed but adds no active days.
  const ins = async (name: string, vendor: string, status: string, at: string, src: string) => { await ds.query('INSERT INTO sites (organization_id, customer_id, name, slug, capacity_kwp, connector_vendor, status, telemetry_source, created_at) VALUES ($1, $2, $3, $4, 100, $5, $6, $7, $8)', [A.org, A.customer, name, `${name}-${A.org}`, vendor, status, src, at]); };
  await ins('Site 2', 'solis', 'dang_hoat_dong', '2025-01-10 17:00:00', 'vendor');
  await ins('Stopped', 'sma', 'ngung_hoat_dong', '2024-12-01 00:00:00', 'vendor');
  await ins('Draft', 'huawei', 'ban_nhap', '2025-01-05 00:00:00', 'vendor');
  await ins('Late', 'sma', 'dang_hoat_dong', '2025-02-01 00:00:00', 'vendor');
  const alert = (org: string, site: string, at: string) => ds.query("INSERT INTO alerts (organization_id, site_id, type, severity, status, title, description, window_date, window_end, detected_at, last_detected_at, drop_pct, baseline_value, current_value, threshold_pct, expected_slots, current_slots, baseline_days) VALUES ($1, $2, 'output_drop', 'cao', 'mo', 'A', 'M', '2025-01-19', $3, $4, $5, 20, 100, 80, 15, 10, 10, 7)", [org, site, at, at, at]);
  await alert(A.org, A.site, '2025-01-10 02:00:00'); await alert(A.org, A.site, '2025-01-19 02:00:00'); await alert(A.org, A.site, '2024-11-01 02:00:00'); // last: before window
  for (let i = 0; i < 5; i++) await alert(B.org, B.site, '2025-01-12 02:00:00'); // B's data must never reach A
  // A tickets: T1 created 10/01 00:00 -> completed 10/01 04:00 (4h), T2 created 12/01 00:00 -> completed 12/01 08:00 (8h) => MTTR 6h; T3 open; T4 completed before window
  const tk = async (code: string, createdAt: string, completedAt: string | null) => {
    const r = await ds.query('INSERT INTO tickets (organization_id, code, site_id, title, status, completed_at, created_at) VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id', [A.org, code, A.site, code, completedAt ? 'hoan_thanh' : 'moi_tao', completedAt, createdAt]);
    await ds.query("INSERT INTO ticket_events (organization_id, ticket_id, type, to_status, created_at) VALUES ($1, $2, 'created', 'moi_tao', $3)", [A.org, r[0].id, createdAt]);
    if (completedAt) await ds.query("INSERT INTO ticket_events (organization_id, ticket_id, type, from_status, to_status, created_at) VALUES ($1, $2, 'status_changed', 'dang_xu_ly', 'hoan_thanh', $3)", [A.org, r[0].id, completedAt]);
  };
  await tk('BT-I1', '2025-01-10 00:00:00', '2025-01-10 04:00:00'); await tk('BT-I2', '2025-01-12 00:00:00', '2025-01-12 08:00:00');
  await tk('BT-I3', '2025-01-15 00:00:00', null); await tk('BT-I4', '2024-10-01 00:00:00', '2024-10-02 00:00:00');
  await ds.query("INSERT INTO impact_survey_items (organization_id, item_key, label, value, unit, source, sample_size, sort_order) VALUES ($1, 'businesses_surveyed', 'Doanh nghiệp được khảo sát', 40, 'business', 'mock', NULL, 0), ($2, 'pain_x', 'Nỗi đau X', 55.5, 'percent', 'measured', 40, 1), ($3, 'pain_bad', 'Sửa tay', 9, 'bogus', 'real', NULL, 2)", [A.org, A.org, A.org]);
}, 180000);

afterAll(async () => {
  for (const code of created) {
    const org = '(SELECT id FROM organizations WHERE code = $1)';
    for (const t of ['impact_survey_items', 'ticket_events', 'tickets', 'ticket_sequences', 'alert_analyses', 'alerts', 'telemetry_samples', 'site_weather_samples', 'telemetry_daily', 'telemetry_device_daily', 'site_simulations', 'devices', 'sites', 'customers', 'refresh_tokens', 'refresh_token_families', 'files', 'users', 'roles']) {
      await ds.query(`DELETE FROM ${t} WHERE organization_id = ${org}`, [code]).catch(() => undefined);
    }
    await ds.query('DELETE FROM organizations WHERE code = $1', [code]).catch(() => undefined);
  }
  await app?.close();
});

describe('GET /reports/impact', () => {
  it('measured + estimated metrics follow the documented formulas (org A fixture)', async () => {
    const r = await impact(A);
    expect(r.period).toEqual({ from: '2024-12-21T17:00:00.000Z', to: '2025-01-20T17:00:00.000Z', days: 30 });
    expect(r.sitesManaged).toMatchObject({ value: 3, unit: 'site', source: 'measured', formula: null }); // Site 2 + stopped + Late (real vendor site created after the demo clock counts from real creation); simulated Site 1 and draft excluded
    expect(r.simulatedSites).toMatchObject({ value: 1, unit: 'site', source: 'mock' });
    expect(r.incidentsDetected).toMatchObject({ value: 2, source: 'measured' }); // B's 5 alerts and the pre-window alert excluded
    expect(r.ticketsCompleted).toMatchObject({ value: 2, source: 'measured' });
    expect(r.meanTimeToResolveHours).toMatchObject({ value: 6, unit: 'hour', source: 'measured' });
    expect(r.platformsReplaced).toMatchObject({ value: 2, source: 'estimated' }); // solis + sma (Late); growatt site is simulated, the stopped sma site is excluded
    // site-days: simulated site 30 + Site 2 10 (created mid-window) + stopped 0 = 40 -> 40 x 0.1h + 2 incidents x 0.5h = 5h ; x 80.000 = 400.000
    expect(r.staffHoursSaved).toMatchObject({ value: 5, source: 'estimated' });
    expect(r.staffHoursSaved.formula).toContain('0,1');
    expect(r.costSavedVnd).toMatchObject({ value: 400000, unit: 'vnd', source: 'estimated' });
    expect(r.survey).toEqual([
      { key: 'businesses_surveyed', label: 'Doanh nghiệp được khảo sát', value: 40, unit: 'business', source: 'mock', sampleSize: null },
      { key: 'pain_x', label: 'Nỗi đau X', value: 55.5, unit: 'percent', source: 'measured', sampleSize: 40 },
      { key: 'pain_bad', label: 'Sửa tay', value: 9, unit: 'percent', source: 'mock', sampleSize: null }, // hand-edited unknown unit/source coerced
    ]);
  });

  it('explicit window and validation', async () => {
    const r = await impact(A, '?from=2025-01-11&to=2025-01-21'); // 10 days: ticket 1 (10/01 11:00 VN) is outside, ticket 2 inside
    expect(r.period.days).toBe(10);
    expect(r.ticketsCompleted.value).toBe(1);
    expect(r.meanTimeToResolveHours.value).toBe(8);
    const bad = await http.get('/api/v1/reports/impact?from=2025-01-11').set(bearer(A.token)).expect(400);
    expect(bad.body).toMatchObject({ statusCode: 400 });
    await http.get('/api/v1/reports/impact?from=2025-02-11&to=2025-01-01').set(bearer(A.token)).expect(400);
  });

  it('tenant isolation: org B sees only its own data, never A\'s', async () => {
    const b = await impact(B);
    expect(b.sitesManaged.value).toBe(0); expect(b.simulatedSites.value).toBe(1); // B's only site is simulated
    expect(b.incidentsDetected.value).toBe(5);
    expect(b.ticketsCompleted.value).toBe(0);
    expect(b.survey).toEqual([]);
  });

  it('empty org: zeros / null MTTR, no survey, nothing claimed beyond what is counted', async () => {
    const e = await impact(E);
    expect(e.sitesManaged.value).toBe(0); expect(e.simulatedSites.value).toBe(0); expect(e.incidentsDetected.value).toBe(0); expect(e.ticketsCompleted.value).toBe(0);
    expect(e.meanTimeToResolveHours).toMatchObject({ value: null, source: 'measured' });
    expect(e.platformsReplaced.value).toBe(0); expect(e.staffHoursSaved.value).toBe(0); expect(e.costSavedVnd.value).toBe(0);
    expect(e.survey).toEqual([]);
  });

  it('401 without a token; 403 without reports:read (TECHNICIAN); VIEWER and MANAGER allowed', async () => {
    await http.get('/api/v1/reports/impact').expect(401);
    const tech = await loginToken(app, 'DTSOLAR', 'tech@dtsolar.vn');
    const r = await http.get('/api/v1/reports/impact').set(bearer(tech)).expect(403);
    expect(r.body).toMatchObject({ statusCode: 403, error: 'Forbidden' });
    await http.get('/api/v1/reports/impact').set(bearer(await loginToken(app, 'DTSOLAR', 'viewer@dtsolar.vn'))).expect(200);
    await http.get('/api/v1/reports/impact').set(bearer(await loginToken(app, 'DTSOLAR', 'admin@dtsolar.vn'))).expect(200);
  });
});
