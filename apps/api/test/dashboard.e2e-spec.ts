import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module';
import { setupApp } from '../src/app.setup';
import { loadEnv } from '../src/config/env';
import { bearer } from './helpers';

loadEnv();
const DEMO_NOW = '2025-01-20 05:45:00'; // 20/01/2025 12:45 UTC+7
const W7_FROM = '2025-01-13T17:00:00.000Z';
const W7_TO = '2025-01-20T17:00:00.000Z';
let app: INestApplication;
let http: ReturnType<typeof request>;
let ds: DataSource;
const created: string[] = [];
const uniq = () => `DB${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`.toUpperCase();

interface Tenant { token: string; org: string; customer: string; site: string }
async function mk(demoNow: string | null): Promise<Tenant> {
  const code = uniq(); created.push(code);
  const token = (await http.post('/api/v1/auth/signup').send({ organizationName: 'Công ty bảng điều khiển', organizationCode: code, fullName: 'Chủ', email: 'o@db.vn', password: 'matkhau123' }).expect(201)).body.accessToken as string;
  const org = String((await ds.query('SELECT id FROM organizations WHERE code = $1', [code]))[0].id);
  if (demoNow) await ds.query('UPDATE organizations SET demo_now = $1 WHERE id = $2', [demoNow, org]);
  const customer = (await http.post('/api/v1/customers').set(bearer(token)).send({ name: 'KH 1', contactName: 'Ba', phone: '0901234567' }).expect(201)).body.id as string;
  const site = (await http.post('/api/v1/sites').set(bearer(token)).send({
    customerId: customer, name: 'Site 1', capacityKwp: 300, connectorVendor: 'growatt', simulationProfile: 'output_drop',
    devices: [{ type: 'inverter', vendor: 'growatt', serial: `SN-${Math.random().toString(36).slice(2, 10)}`, ratedKw: 100 }],
  }).expect(201)).body.id as string;
  return { token, org, customer, site };
}

const sql = (q: string, p: unknown[] = []) => ds.query(q, p);
async function addAlert(org: string, site: string, detectedAt: string, status = 'mo', title = 'Cảnh báo'): Promise<void> {
  await sql(
    "INSERT INTO alerts (organization_id, site_id, type, severity, status, title, description, window_date, window_end, detected_at, last_detected_at, drop_pct, baseline_value, current_value, threshold_pct, expected_slots, current_slots, baseline_days) VALUES ($1, $2, 'output_drop', 'cao', $3, $4, 'Mô tả', '2025-01-19', $5, $6, $7, 20, 100, 80, 15, 10, 10, 7)",
    [org, site, status, title, detectedAt, detectedAt, detectedAt],
  );
}
const day = (org: string, site: string, d: string, kwh: number) => sql('INSERT INTO telemetry_daily (organization_id, site_id, day, energy_kwh, peak_power_kw, irradiation_kwh_m2) VALUES ($1, $2, $3, $4, 100, 5)', [org, site, d, kwh]);
const putSummary = (org: string, metric: string, value: unknown) => sql("INSERT INTO demo_screen_summaries (organization_id, screen, metric_key, scope_key, range_key, value) VALUES ($1, 'dashboard', $2, 'org', 'W7', $3)", [org, metric, JSON.stringify(value)]);
const dash = async (t: Tenant, qs = '') => (await http.get(`/api/v1/dashboard${qs}`).set(bearer(t.token)).expect(200)).body;

let A: Tenant; // demo org
let B: Tenant; // plain org (real clock)

beforeAll(async () => {
  const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
  app = mod.createNestApplication();
  setupApp(app);
  await app.listen(0, '127.0.0.1');
  ds = app.get(DataSource);
  http = request(app.getHttpServer());
  A = await mk(DEMO_NOW);
  B = await mk(null);

  // A: customer c1 (01/01), c2 (18/01); site s1 300 kWp (01/01), s2 200 kWp giam_hieu_suat (18/01), s3 100 kWp deleted on 16/01
  await sql('UPDATE customers SET created_at = $1 WHERE organization_id = $2', ['2025-01-01 00:00:00', A.org]);
  await sql('UPDATE sites SET created_at = $1 WHERE id = $2', ['2025-01-01 00:00:00', A.site]);
  await sql("INSERT INTO customers (organization_id, code, name, type, status, created_at) VALUES ($1, 'KH-9001', 'KH 2', 'doanh_nghiep', 'active', '2025-01-18 00:00:00')", [A.org]);
  const insSite = async (name: string, kwp: number, status: string, createdAt: string, deletedAt: string | null) => {
    const r = await sql('INSERT INTO sites (organization_id, customer_id, name, slug, capacity_kwp, connector_vendor, status, created_at, deleted_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id', [A.org, A.customer, name, `${name}-${A.org}`.toLowerCase().replace(/\s/g, '-'), kwp, 'growatt', status, createdAt, deletedAt]);
    return String(r[0].id);
  };
  await insSite('Site 2', 200, 'giam_hieu_suat', '2025-01-18 00:00:00', null);
  await insSite('Site 3', 100, 'dang_hoat_dong', '2025-01-01 00:00:00', '2025-01-16 00:00:00');
  await addAlert(A.org, A.site, '2025-01-10 02:00:00', 'mo', 'A1 cũ');
  await addAlert(A.org, A.site, '2025-01-19 02:00:00', 'mo', 'A2');
  await addAlert(A.org, A.site, '2025-01-20 03:00:00', 'mo', 'A3 mới nhất');
  await addAlert(A.org, A.site, '2025-01-18 02:00:00', 'da_xu_ly', 'A4 đã xử lý');
  await sql('DELETE FROM telemetry_daily WHERE organization_id = $1', [A.org]);
  // flows: previous window [06/01 17Z, 13/01 17Z) -> VN days 07..13/01; current VN days 14..20/01; 21/01 is after org now
  await day(A.org, A.site, '2025-01-10', 450); await day(A.org, A.site, '2025-01-13', 150);
  await day(A.org, A.site, '2025-01-14', 900); await day(A.org, A.site, '2025-01-20', 600); await day(A.org, A.site, '2025-01-21', 777);
}, 180000);

afterAll(async () => {
  for (const code of created) {
    const org = '(SELECT id FROM organizations WHERE code = $1)';
    for (const t of ['demo_screen_summaries', 'ticket_events', 'tickets', 'ticket_sequences', 'alert_analyses', 'alerts', 'telemetry_samples', 'site_weather_samples', 'telemetry_daily', 'telemetry_device_daily', 'site_simulations', 'devices', 'sites', 'customers', 'refresh_tokens', 'refresh_token_families', 'files', 'users', 'roles']) {
      await ds.query(`DELETE FROM ${t} WHERE organization_id = ${org}`, [code]).catch(() => undefined);
    }
    await ds.query('DELETE FROM organizations WHERE code = $1', [code]).catch(() => undefined);
  }
  await app?.close();
});

describe('GET /dashboard range', () => {
  it('default = W7 of the org clock; previous window has the same length and ends at from', async () => {
    const d = await dash(A);
    expect(d.range).toEqual({ from: W7_FROM, to: W7_TO, previousFrom: '2025-01-06T17:00:00.000Z' });
    expect(d.today).toBe('2025-01-20');
    expect(d.kpis).toEqual({ customers: 2, plants: 2, capacityMwp: 0.5, openIncidents: 3 });
    expect(d.previous.kpis).toEqual({ customers: 1, plants: 2, capacityMwp: 0.4, openIncidents: 1 });
    expect(d.authored).toEqual({ openIncidentsPrevious: false, production: false, plantStatusLabels: false, aiSuggestion: false });
  });

  it('ISO instants and YYYY-MM-DD resolve to the same window; a custom window shifts previous', async () => {
    expect(await dash(A, `?from=${W7_FROM}&to=${W7_TO}`)).toEqual(await dash(A, '?from=2025-01-14&to=2025-01-21'));
    const d = await dash(A, '?from=2025-01-17&to=2025-01-20'); // 17..19/01 (3 days)
    expect(d.range).toEqual({ from: '2025-01-16T17:00:00.000Z', to: '2025-01-19T17:00:00.000Z', previousFrom: '2025-01-13T17:00:00.000Z' });
    // snapshot at 19/01 16:59:59.999Z: site 3 (deleted 16/01) gone, customer 2 + site 2 present; previous at 16/01 17:00Z
    expect(d.kpis).toMatchObject({ customers: 2, plants: 2, openIncidents: 2 });
    expect(d.previous.kpis).toMatchObject({ customers: 1, plants: 1, capacityMwp: 0.3, openIncidents: 1 });
  });

  it('production per VN day: window bounds at VN midnight, capped at org now, previous total over the previous window', async () => {
    const d = await dash(A);
    expect(d.production.map((p: { date: string }) => p.date)).toEqual(['2025-01-14', '2025-01-20']);
    expect(d.production[0]).toEqual({ date: '2025-01-14', energyMwh: 0.9, prPercent: 60 });
    expect(d.totalEnergyMwh).toBe(1.5);
    expect(d.totalEnergyPrevMwh).toBe(0.6); // 10/01 + 13/01
    expect(d.totalEnergyDeltaPct).toBe(150);
    expect(d.previous.totalEnergyMwh).toBe(0.6);
    // single day: 14/01 only (13/01 and 15/01 excluded)
    const one = await dash(A, '?from=2025-01-14&to=2025-01-15');
    expect(one.production.map((p: { date: string }) => p.date)).toEqual(['2025-01-14']);
    expect(one.totalEnergyMwh).toBe(0.9);
    expect(one.totalEnergyPrevMwh).toBe(0.15); // 13/01
    // a window starting after org now: no flow, snapshots still capped at now
    const fut = await dash(A, '?from=2025-02-01&to=2025-02-08');
    expect(fut.production).toEqual([]);
    expect(fut.totalEnergyMwh).toBe(0);
    expect(fut.kpis).toEqual({ customers: 2, plants: 2, capacityMwp: 0.5, openIncidents: 3 });
  });

  it('soft-deleted alerts leave current and previous incident counts; a future window caps previous production at org now', async () => {
    await addAlert(A.org, A.site, '2025-01-10 03:00:00', 'mo', 'A6 đã xóa');
    await addAlert(A.org, A.site, '2025-01-19 03:00:00', 'mo', 'A7 đã xóa');
    await addAlert(A.org, A.site, '2025-01-10 04:00:00', 'mo', 'A8 đã xóa');
    await sql("UPDATE alerts SET deleted_at = '2025-01-19 04:00:00' WHERE organization_id = $1 AND title IN ('A6 đã xóa', 'A7 đã xóa')", [A.org]);
    await sql("UPDATE alerts SET deleted_at = '2025-01-11 04:00:00' WHERE organization_id = $1 AND title = 'A8 đã xóa'", [A.org]);
    const d = await dash(A);
    expect(d.kpis.openIncidents).toBe(3);
    expect(d.previous.kpis.openIncidents).toBe(2); // A1 + A6 (deleted 19/01, after the previous snapshot); A8 was deleted 11/01, before it
    // window 21..27/01: previous = 14..20/01 is entirely <= now (cap only trims days after 20/01), 21/01 row excluded
    const fut = await dash(A, '?from=2025-01-21&to=2025-01-28');
    expect(fut.production).toEqual([]);
    expect(fut.totalEnergyPrevMwh).toBe(1.5);
    // previous window 20/01 only (cap at org today)
    const f2 = await dash(A, '?from=2025-01-21&to=2025-01-22');
    expect(f2.totalEnergyPrevMwh).toBe(0.6); // previous = 20/01 only
    await sql("DELETE FROM alerts WHERE organization_id = $1 AND title LIKE '%đã xóa'", [A.org]);
  });

  it('donut counts and computed percent labels (vi-VN comma)', async () => {
    const d = await dash(A);
    expect(d.plantStatus).toEqual({ hoat_dong: 1, giam_hieu_suat: 1, su_co: 0 });
    expect(d.plantStatusLabels).toEqual({ hoat_dong: '50,0', giam_hieu_suat: '50,0', su_co: '0,0' });
  });

  it('latest alerts: newest first, at most 4', async () => {
    const d = await dash(A);
    expect(d.recentAlerts).toHaveLength(4);
    expect(d.recentAlerts[0].title).toBe('A3 mới nhất');
    expect(d.recentAlerts.map((a: { title: string }) => a.title)).toEqual(['A3 mới nhất', 'A2', 'A4 đã xử lý', 'A1 cũ']);
  });

  it('rejects half-open, inverted, invalid and over-long ranges', async () => {
    for (const qs of ['?from=2025-01-14', '?to=2025-01-14', '?from=2025-01-20&to=2025-01-14', '?from=2025-02-30&to=2025-03-01', '?from=x&to=y', '?from=2025-01-13T17:30:00.000Z&to=2025-01-20T17:00:00.000Z', '?from=2025-01-13T17:00:00.000Z&to=2025-01-20T18:00:00.000Z', '?from=2020-01-01&to=2025-01-01']) {
      await http.get(`/api/v1/dashboard${qs}`).set(bearer(A.token)).expect(400);
    }
  });

  it('org isolation: another org sees only its own data', async () => {
    const d = await dash(B);
    expect(d.kpis.customers).toBe(1);
    expect(d.kpis.plants).toBe(1);
    expect(d.kpis.openIncidents).toBe(0);
    expect(d.recentAlerts).toEqual([]);
    expect(d.production).toEqual([]);
    const a = await dash(A);
    expect(a.kpis.customers).toBe(2);
  });
});

describe('authored summaries (R2)', () => {
  const S1 = { days: ['2025-01-14', '2025-01-15', '2025-01-16'], mwh: [11.1, 22.2, 33.3], prPct: [80, 82, 84], totalMwh: 66.6, previousTotalMwh: 60, deltaPct: 11 };
  const S4 = { siteName: 'Site 1', headline: 'Tiêu đề thử', body: 'Nội dung thử', recommendation: 'Khuyến nghị thử' };
  beforeAll(async () => {
    for (const t of [A, B]) {
      await putSummary(t.org, 'production.series', S1);
      await putSummary(t.org, 'siteStatus.labels', { dang_hoat_dong: '11,1', giam_hieu_suat: '22,2', su_co: '33,3' });
      await putSummary(t.org, 'kpi.openIncidents.previous', { previous: 99 });
      await putSummary(t.org, 'ai.suggestion', S4);
    }
  });

  it('demo org + default W7 window: S1-S4 override only their figures and are flagged', async () => {
    const d = await dash(A);
    expect(d.authored).toEqual({ openIncidentsPrevious: true, production: true, plantStatusLabels: true, aiSuggestion: true });
    expect(d.production).toEqual([{ date: '2025-01-14', energyMwh: 11.1, prPercent: 80 }, { date: '2025-01-15', energyMwh: 22.2, prPercent: 82 }, { date: '2025-01-16', energyMwh: 33.3, prPercent: 84 }]);
    expect(d.totalEnergyMwh).toBe(66.6);
    expect(d.totalEnergyPrevMwh).toBe(60);
    expect(d.totalEnergyDeltaPct).toBe(11);
    expect(d.prAvgPercent).toBe(82);
    expect(d.plantStatusLabels).toEqual({ hoat_dong: '11,1', giam_hieu_suat: '22,2', su_co: '33,3' });
    expect(d.previous.kpis.openIncidents).toBe(99);
    expect(d.aiSuggestion).toMatchObject({ headline: 'Tiêu đề thử', detail: 'Nội dung thử', recommendation: 'Khuyến nghị thử', siteName: 'Site 1', authored: true });
    // everything else stays domain
    expect(d.kpis).toEqual({ customers: 2, plants: 2, capacityMwp: 0.5, openIncidents: 3 });
    expect(d.plantStatus).toEqual({ hoat_dong: 1, giam_hieu_suat: 1, su_co: 0 });
    expect(d.previous.kpis).toMatchObject({ customers: 1, plants: 2, capacityMwp: 0.4 });
    expect(d.recentAlerts[0].title).toBe('A3 mới nhất');
  });

  it('non-default window (shifted, shorter, longer): domain values, authored false', async () => {
    for (const qs of ['?from=2025-01-13&to=2025-01-20', '?from=2025-01-14&to=2025-01-20', '?from=2025-01-13&to=2025-01-21']) {
      const d = await dash(A, qs);
      expect(d.authored).toEqual({ openIncidentsPrevious: false, production: false, plantStatusLabels: false, aiSuggestion: false });
      expect(d.totalEnergyMwh).not.toBe(66.6);
      expect(d.aiSuggestion?.authored).toBeUndefined();
    }
    expect((await dash(A, '?from=2025-01-14&to=2025-01-21')).authored.production).toBe(true); // exact W7 again
  });

  it('S4 without an open alert on its site falls back to the domain suggestion', async () => {
    await sql("UPDATE alerts SET status = 'da_xu_ly' WHERE organization_id = $1", [A.org]);
    try {
      const d = await dash(A);
      expect(d.authored.aiSuggestion).toBe(false);
      expect(d.aiSuggestion).toBeNull();
      expect(d.authored.production).toBe(true);
    } finally { await sql("UPDATE alerts SET status = 'mo' WHERE organization_id = $1 AND title <> 'A4 đã xử lý'", [A.org]); }
  });

  it('org without demo_now: rows are ignored (domain, authored false)', async () => {
    const d = await dash(B);
    expect(d.authored).toEqual({ openIncidentsPrevious: false, production: false, plantStatusLabels: false, aiSuggestion: false });
    expect(d.aiSuggestion).toBeNull();
    expect(d.production).toEqual([]);
  });
});
