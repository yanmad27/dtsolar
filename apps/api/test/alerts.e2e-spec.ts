import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { ROLE_PERMISSIONS, RoleCode, formatAlertTypeWithDetail, type AlertAnalysisDto, type AlertDetail, type AlertDto, type AlertListResponse, type AlertType, type DetectResult } from '@dt/shared';
import { formatVi } from '../src/ai/rule-based-root-cause-analyzer';
import { AppModule } from '../src/app.module';
import { setupApp } from '../src/app.setup';
import { loadEnv } from '../src/config/env';
import { AlertsPermissions1796808098485 } from '../src/database/migrations/1796808098485-AlertsPermissions';
import { AlertTypesDetail1796812621956 } from '../src/database/migrations/1796812621956-AlertTypesDetail';
import { runSeed } from '../src/database/seeds/seed';
import { AlertDetectionService } from '../src/modules/alerts/alert-detection.service';
import { Clock } from '../src/core/clock';
import { generateSite } from '../src/modules/telemetry/telemetry.generator';
import { addDays, localDateOf, sqlDateTime } from '../src/modules/telemetry/time';
import { bearer, loginToken } from './helpers';

loadEnv();
let app: INestApplication;
let http: ReturnType<typeof request>;
let ds: DataSource;
let NOW: Date;
let detection: AlertDetectionService;
let dtAdmin: string;
let dtViewer: string;
let dtTech: string;
const created: string[] = [];
const uniq = () => `AL${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`.toUpperCase();
const serial = () => `SN-${Math.random().toString(36).slice(2, 10)}`.toUpperCase();
/** Business time is FIXED (16:00 local): nothing here depends on the wall clock. */
const FIXED = new Date('2026-06-15T09:00:00Z');
NOW = FIXED;
const TODAY = localDateOf(FIXED);

interface Tenant { token: string; org: string; customer: string }
async function signup(): Promise<Tenant> {
  const code = uniq(); created.push(code);
  const res = await http.post('/api/v1/auth/signup').send({ organizationName: 'Công ty CB', organizationCode: code, fullName: 'Chủ', email: 'o@cb.vn', password: 'matkhau123' }).expect(201);
  const token = res.body.accessToken as string;
  const org = String((await ds.query('SELECT id FROM organizations WHERE code = ?', [code]))[0].id);
  const customer = (await http.post('/api/v1/customers').set(bearer(token)).send({ name: 'KH cảnh báo' }).expect(201)).body.id as string;
  return { token, org, customer };
}
const inverters = (n: number) => Array.from({ length: n }, () => ({ type: 'inverter', vendor: 'growatt', serial: serial(), ratedKw: 100 }));
/** A site with generated telemetry; `profile`/`drop` set before generation. */
async function mkSite(t: Tenant, opts: { profile?: 'normal' | 'output_drop'; drop?: number; generate?: boolean; devices?: number; genNow?: Date } = {}) {
  const res = await http.post('/api/v1/sites').set(bearer(t.token)).send({ customerId: t.customer, name: `Site ${uniq()}`, capacityKwp: 300, connectorVendor: 'growatt', simulationProfile: opts.profile ?? 'output_drop', devices: inverters(opts.devices ?? 3) }).expect(201);
  const site = res.body as { id: string; devices: { id: string }[] };
  site.devices.sort((a, b) => (BigInt(a.id) < BigInt(b.id) ? -1 : 1)); // the generator orders by id: devices[1] carries the scenario
  if (opts.drop !== undefined) await ds.query('UPDATE site_simulations SET drop_percent = ? WHERE site_id = ?', [opts.drop, site.id]);
  if (opts.generate !== false) await generateSite(ds, t.org, site.id, { now: opts.genNow ?? FIXED });
  return site;
}
const detect = (t: string, siteId: string) => http.post(`/api/v1/sites/${siteId}/detect`).set(bearer(t));
const detectOk = async (t: Tenant, siteId: string) => (await detect(t.token, siteId).expect(200)).body as DetectResult;
const analyze = (t: string, id: string) => http.post(`/api/v1/alerts/${id}/analysis`).set(bearer(t));
const countAlerts = async (siteId: string) => Number((await ds.query('SELECT COUNT(*) n FROM alerts WHERE site_id = ?', [siteId]))[0].n);
const setState = (siteId: string, status: 'ready' | 'pending') => ds.query('UPDATE site_simulations SET generation_status = ? WHERE site_id = ?', [status, siteId]);
type Compare = (org: string, deviceId: string, date: string, end: Date) => Promise<unknown>;
const spies: jest.SpyInstance[] = [];
afterEach(() => { while (spies.length) spies.pop()!.mockRestore(); });

let A: Tenant;
let B: Tenant;
let siteA: Awaited<ReturnType<typeof mkSite>>;
let alertA: AlertDto;

beforeAll(async () => {
  process.env.AUTH_THROTTLE_LIMIT = '1000';
  const mod = await Test.createTestingModule({ imports: [AppModule] }).overrideProvider(Clock).useValue({ now: () => NOW, snapshotNow: async () => NOW, demoNow: async () => null }).compile();
  app = mod.createNestApplication();
  setupApp(app);
  await app.init();
  await app.listen(0, '127.0.0.1'); // #112: loopback-only, see test/env.ts
  ds = app.get(DataSource);
  detection = app.get(AlertDetectionService);
  detection.cooldownMs = 0; // the cooldown has its own test
  await runSeed(ds);
  http = request(app.getHttpServer());
  dtAdmin = await loginToken(app, 'DTSOLAR', 'admin@dtsolar.vn');
  dtViewer = await loginToken(app, 'DTSOLAR', 'viewer@dtsolar.vn');
  dtTech = await loginToken(app, 'DTSOLAR', 'tech@dtsolar.vn');
  A = await signup();
  B = await signup();
  siteA = await mkSite(A);
}, 120000);

afterAll(async () => {
  for (const code of created) {
    const org = '(SELECT id FROM organizations WHERE code = ?)';
    for (const t of ['alert_analyses', 'alerts', 'telemetry_samples', 'site_weather_samples', 'telemetry_daily', 'telemetry_device_daily', 'site_simulations', 'devices', 'sites', 'customers', 'refresh_tokens', 'refresh_token_families', 'files', 'users', 'roles']) {
      await ds.query(`DELETE FROM ${t} WHERE organization_id = ${org}`, [code]).catch(() => undefined);
    }
    await ds.query('DELETE FROM organizations WHERE code = ?', [code]).catch(() => undefined);
  }
  await app?.close();
});

describe('dashboard before any alert (honest empty state)', () => {
  it('a fresh org has no recent alerts, 0 open incidents and no AI hint', async () => {
    const d = (await http.get('/api/v1/dashboard').set(bearer(A.token)).expect(200)).body;
    expect(d.recentAlerts).toEqual([]);
    expect(d.kpis.openIncidents).toBe(0);
    expect(d.aiSuggestion).toBeNull();
  });
});

describe('detection', () => {
  it('raises ONE alert for the dropped inverter (-18 %, trung_binh), labelled simulated; D-1 is covered by today', async () => {
    const r = await detectOk(A, siteA.id);
    expect(r.created).toHaveLength(1);
    expect(r.updated).toEqual([]);
    expect(r.simulated).toBe(true);
    expect(r.thresholdPercent).toBe(15);
    alertA = r.created[0];
    expect(alertA).toMatchObject({ siteId: siteA.id, type: 'output_drop', severity: 'trung_binh', status: 'mo', simulated: true, unit: 'kWh', fixtureKey: null, seenAt: null, latestAnalysisId: null });
    expect(alertA.id).toMatch(/^\d+$/);
    expect(alertA.deviceId).toBe(siteA.devices[1].id); // the 2nd inverter carries the scenario
    expect(alertA.changePercent).toBeCloseTo(-18, 1);
    expect(alertA.dropPercent).toBeCloseTo(18, 1);
    expect(alertA.currentValue).toBeLessThan(alertA.baselineValue);
    expect(alertA.window).toMatchObject({ date: TODAY, timezone: 'UTC+7', end: FIXED.toISOString() });
    expect(alertA.coverage).toMatchObject({ baselineDays: 7, currentPct: 100 });
    expect(await countAlerts(siteA.id)).toBe(1);
  });

  it('detect twice (and concurrently) -> still 1 alert; the repeat is "unchanged"', async () => {
    const again = await detectOk(A, siteA.id);
    expect(again.created).toEqual([]);
    expect(again.updated).toEqual([]);
    expect(again.unchanged.map((a) => a.id)).toEqual([alertA.id]);
    await Promise.all([detect(A.token, siteA.id), detect(A.token, siteA.id), detect(A.token, siteA.id)]);
    expect(await countAlerts(siteA.id)).toBe(1);
  });

  it('a changed measurement updates the same alert (no second row)', async () => {
    await ds.query('UPDATE alerts SET drop_pct = 1, severity = ? WHERE id = ?', ['thap', alertA.id]);
    const r = await detectOk(A, siteA.id);
    expect(r.created).toEqual([]);
    expect(r.updated).toHaveLength(1);
    expect(r.updated[0]).toMatchObject({ id: alertA.id, severity: 'trung_binh' });
    expect(await countAlerts(siteA.id)).toBe(1);
  });

  it('a healthy site (profile normal) raises nothing', async () => {
    const s = await mkSite(A, { profile: 'normal' });
    const r = await detectOk(A, s.id);
    expect(r.created).toEqual([]);
    expect(r.skipped).toEqual([]);
    expect(await countAlerts(s.id)).toBe(0);
  });

  it('severity follows the drop size: 30 % -> cao', async () => {
    const s = await mkSite(A, { drop: 30 });
    const r = await detectOk(A, s.id);
    expect(r.created[0]).toMatchObject({ severity: 'cao' });
    expect(r.created[0].dropPercent).toBeCloseTo(30, 1);
  });

  it('the threshold is honoured: an 12 % drop is below the default 15 % -> no alert', async () => {
    const s = await mkSite(A, { drop: 12 });
    const r = await detectOk(A, s.id);
    expect(r.created).toEqual([]);
    expect(await countAlerts(s.id)).toBe(0);
  });

  it('unavailable data never alerts: no telemetry, or baseline missing', async () => {
    const empty = await mkSite(A, { generate: false });
    const r1 = await detectOk(A, empty.id);
    expect(r1.created).toEqual([]);
    expect(r1.skipped.length).toBeGreaterThan(0);
    expect(r1.skipped.every((s) => ['current_incomplete', 'no_expected_slots', 'baseline_incomplete'].includes(s.reason))).toBe(true);
    const holes = await mkSite(A);
    await ds.query('DELETE FROM telemetry_samples WHERE site_id = ? AND recorded_at < ?', [holes.id, sqlDateTime(new Date(FIXED.getTime() - 2 * 86_400_000))]);
    const r2 = await detectOk(A, holes.id);
    expect(r2.created).toEqual([]);
    expect(r2.skipped.some((s) => s.reason === 'baseline_incomplete')).toBe(true);
    expect(await countAlerts(holes.id)).toBe(0);
  });

  it('a regenerating site never alerts (pending is reported as regenerating)', async () => {
    const s = await mkSite(A);
    await setState(s.id, 'pending');
    const r = await detectOk(A, s.id);
    expect(r.created).toEqual([]);
    expect(r.skipped.length).toBeGreaterThan(0);
    expect(r.skipped.every((x) => x.reason === 'regenerating')).toBe(true);
    expect(await countAlerts(s.id)).toBe(0);
    await setState(s.id, 'ready');
    expect((await detectOk(A, s.id)).created).toHaveLength(1); // ready again -> detected
  });

  it('race: the revision moves WHILE comparing -> the whole read is rejected (state_changed), nothing is written', async () => {
    const s = await mkSite(A);
    const svc = detection as unknown as { compare: Compare };
    const orig = svc.compare.bind(detection);
    spies.push(jest.spyOn(svc, 'compare').mockImplementation(async (...args: Parameters<Compare>) => {
      const r = await orig(...args);
      await ds.query('UPDATE site_simulations SET revision = revision + 1 WHERE site_id = ?', [s.id]); // a re-arm completed mid-read
      return r;
    }));
    const r = await detectOk(A, s.id);
    expect(r.created).toEqual([]);
    expect(r.updated).toEqual([]);
    expect(r.skipped.length).toBeGreaterThan(0);
    expect(r.skipped.every((x) => x.reason === 'state_changed')).toBe(true);
    expect(await countAlerts(s.id)).toBe(0);
    spies.pop()!.mockRestore();
    expect((await detectOk(A, s.id)).created).toHaveLength(1); // stable state -> accepted
  });

  it('race: the site turns pending WHILE comparing -> rejected as regenerating', async () => {
    const s = await mkSite(A);
    const svc = detection as unknown as { compare: Compare };
    const orig = svc.compare.bind(detection);
    spies.push(jest.spyOn(svc, 'compare').mockImplementation(async (...args: Parameters<Compare>) => {
      const r = await orig(...args);
      await setState(s.id, 'pending');
      return r;
    }));
    const r = await detectOk(A, s.id);
    expect(r.created).toEqual([]);
    expect(r.skipped.every((x) => x.reason === 'regenerating')).toBe(true);
    expect(await countAlerts(s.id)).toBe(0);
  });

  it('the generation state is read before AND after the comparison', async () => {
    const s = await mkSite(A, { profile: 'normal' });
    const state = jest.spyOn(detection, 'state');
    spies.push(state);
    await detectOk(A, s.id);
    expect(state).toHaveBeenCalledTimes(2);
  });

  it('only a site of the caller org can be detected: foreign / unknown / malformed -> 404', async () => {
    await detect(B.token, siteA.id).expect(404);
    await detect(A.token, '999999999').expect(404);
    await detect(A.token, 'abc').expect(404);
  });
});

describe('alerts API', () => {
  it('GET /alerts: envelope, default page size 8, filters, org isolation', async () => {
    const list = (await http.get('/api/v1/alerts').set(bearer(A.token)).expect(200)).body;
    expect(list).toMatchObject({ page: 1, pageSize: 8 });
    expect(list.total).toBeGreaterThanOrEqual(3);
    expect(list.summary.open).toBeGreaterThanOrEqual(3);
    const mine = list.items.find((a: AlertDto) => a.id === alertA.id);
    expect(mine).toMatchObject({ siteName: expect.any(String), deviceCode: expect.any(String), simulated: true });
    // `simulated` follows the site's data source: a vendor site's alert is real data, a simulator site's is marked.
    await ds.query("UPDATE sites SET telemetry_source = 'vendor' WHERE id = ?", [siteA.id]);
    try {
      const vendor = (await http.get(`/api/v1/alerts?siteId=${siteA.id}`).set(bearer(A.token)).expect(200)).body.items.find((a: AlertDto) => a.id === alertA.id);
      expect(vendor.simulated).toBe(false);
    } finally { await ds.query("UPDATE sites SET telemetry_source = 'simulated' WHERE id = ?", [siteA.id]); }
    const bySite = (await http.get(`/api/v1/alerts?siteId=${siteA.id}`).set(bearer(A.token)).expect(200)).body;
    expect(bySite.items.map((a: AlertDto) => a.id)).toEqual([alertA.id]);
    expect((await http.get('/api/v1/alerts?severity=cao').set(bearer(A.token)).expect(200)).body.items.every((a: AlertDto) => a.severity === 'cao')).toBe(true);
    expect((await http.get('/api/v1/alerts?severity=thap').set(bearer(A.token)).expect(200)).body.total).toBe(0);
    expect((await http.get('/api/v1/alerts?status=da_xu_ly').set(bearer(A.token)).expect(200)).body.total).toBe(0);
    expect((await http.get('/api/v1/alerts?type=output_drop&from=2000-01-01&to=2100-01-01').set(bearer(A.token)).expect(200)).body.total).toBe(list.total);
    expect((await http.get('/api/v1/alerts?from=2100-01-01').set(bearer(A.token)).expect(200)).body.total).toBe(0);
    await http.get('/api/v1/alerts?severity=xxx').set(bearer(A.token)).expect(400);
    await http.get('/api/v1/alerts?siteId=abc').set(bearer(A.token)).expect(400);
    await http.get('/api/v1/alerts?pageSize=101').set(bearer(A.token)).expect(400);
    expect((await http.get('/api/v1/alerts').set(bearer(B.token)).expect(200)).body.items).toEqual([]);
  });

  it('pagination: 9+ alerts -> 8 on page 1, rest on page 2, total counts all', async () => {
    const t = await signup();
    const s = await mkSite(t, { devices: 1 });
    const dev = s.devices[0].id;
    for (let i = 0; i < 10; i++) {
      await ds.query(
        'INSERT INTO alerts (organization_id, site_id, device_id, type, severity, status, title, description, window_date, window_end, detected_at, last_detected_at, drop_pct, baseline_value, current_value, unit, threshold_pct, expected_slots, current_slots, baseline_days, simulated) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)',
        [t.org, s.id, dev, 'output_drop', 'thap', 'mo', 'x', 'y', addDays('2026-01-01', i), FIXED, new Date(FIXED.getTime() - i * 60_000), FIXED, 20, 100, 80, 'kWh', 15, 53, 53, 7],
      );
    }
    const p1 = (await http.get('/api/v1/alerts').set(bearer(t.token)).expect(200)).body;
    const p2 = (await http.get('/api/v1/alerts?page=2').set(bearer(t.token)).expect(200)).body;
    expect([p1.items.length, p2.items.length, p1.total, p2.total]).toEqual([8, 2, 10, 10]);
    expect(new Set([...p1.items, ...p2.items].map((a: AlertDto) => a.id)).size).toBe(10);
    expect(p1.items[0].detectedAt >= p1.items[1].detectedAt).toBe(true); // newest first
  });

  it('GET /alerts/:id and PATCH (mark seen / unseen)', async () => {
    const got = (await http.get(`/api/v1/alerts/${alertA.id}`).set(bearer(A.token)).expect(200)).body as AlertDto;
    expect(got).toMatchObject({ id: alertA.id, siteSlug: expect.any(String), seenAt: null });
    const seen = (await http.patch(`/api/v1/alerts/${alertA.id}`).set(bearer(A.token)).send({ seen: true }).expect(200)).body as AlertDto;
    expect(seen.seenAt).toBe(FIXED.toISOString());
    expect(seen.status).toBe('mo');
    expect(((await http.patch(`/api/v1/alerts/${alertA.id}`).set(bearer(A.token)).send({ seen: false }).expect(200)).body as AlertDto).seenAt).toBeNull();
    await http.patch(`/api/v1/alerts/${alertA.id}`).set(bearer(A.token)).send({ seen: 'yes' }).expect(400);
    await http.patch(`/api/v1/alerts/${alertA.id}`).set(bearer(A.token)).send({}).expect(400);
    await http.get('/api/v1/alerts/abc').set(bearer(A.token)).expect(404);
    await http.get('/api/v1/alerts/999999999').set(bearer(A.token)).expect(404);
  });

  it('permissions: 401 without token; VIEWER/TECHNICIAN read only; detect/patch need alerts:write; analysis needs alerts:analyze', async () => {
    await http.get('/api/v1/alerts').expect(401);
    await http.post('/api/v1/sites/1/detect').expect(401);
    const dtAlert = (await http.get('/api/v1/alerts').set(bearer(dtViewer)).expect(200)).body.items[0] as AlertDto;
    await http.get(`/api/v1/alerts/${dtAlert.id}`).set(bearer(dtViewer)).expect(200);
    await http.get(`/api/v1/alerts/${dtAlert.id}/analyses`).set(bearer(dtViewer)).expect(200);
    for (const tk of [dtViewer, dtTech]) {
      await http.patch(`/api/v1/alerts/${dtAlert.id}`).set(bearer(tk)).send({ seen: true }).expect(403);
      await http.post(`/api/v1/sites/${dtAlert.siteId}/detect`).set(bearer(tk)).expect(403);
      await analyze(tk, dtAlert.id).expect(403);
    }
    await http.get('/api/v1/alerts').set(bearer(dtTech)).expect(200);
  });

  it('the demo analysis handler is gone: a fixture key is not an id', async () => {
    await analyze(dtAdmin, 'alert-la1-output-drop').expect(404);
    await analyze(dtAdmin, 'alert-bd-offline').expect(404);
  });
});

describe('fixture alert-la1-output-drop (DTSOLAR seed, read-only)', () => {
  it('#193: on a freshly seeded DB the showcase alert is analysable at once (no detect first) with plausible confidence', async () => {
    const fx = (await ds.query("SELECT a.id, a.sim_revision r, (SELECT revision FROM site_simulations s WHERE s.site_id = a.site_id AND s.deleted_at IS NULL) sr FROM alerts a JOIN organizations o ON o.id = a.organization_id WHERE o.code = 'DTSOLAR' AND a.fixture_key = 'alert-la1-output-drop'"))[0];
    expect(Number(fx.r)).toBe(Number(fx.sr)); // the seed stamps the site simulation's current revision
    const before = Number((await ds.query('SELECT COALESCE(MAX(version), 0) v FROM alert_analyses WHERE alert_id = ?', [fx.id]))[0].v);
    try {
      const res = (await analyze(dtAdmin, String(fx.id)).expect((r) => { if (![200, 201].includes(r.status)) throw new Error(`analysis ${r.status}: ${JSON.stringify(r.body)}`); })).body;
      expect(res.confidence).toBeGreaterThanOrEqual(0.6);
      expect(res.evidence.length).toBeGreaterThanOrEqual(3);
    } finally { await ds.query('DELETE FROM alert_analyses WHERE alert_id = ? AND version > ?', [fx.id, before]); }
  });
  it('exists once, long-an-1 / INV-02, -18,7 %, with analysis v1 and numbers from evidence', async () => {
    expect(Number((await ds.query("SELECT COUNT(*) n FROM alerts a JOIN organizations o ON o.id = a.organization_id WHERE o.code = 'DTSOLAR' AND a.fixture_key = 'alert-la1-output-drop'"))[0].n)).toBe(1);
    const list = (await http.get('/api/v1/alerts?pageSize=100').set(bearer(dtAdmin)).expect(200)).body;
    const fx = list.items.find((a: AlertDto) => a.fixtureKey === 'alert-la1-output-drop') as AlertDto;
    expect(fx).toBeDefined();
    expect(fx).toMatchObject({ siteSlug: 'long-an-1', siteName: 'NM ĐMT Long An 1', deviceCode: 'INV-02', type: 'output_drop', simulated: true });
    expect(fx.dropPercent).toBeCloseTo(18.7, 1);
    expect(fx.changePercent).toBeCloseTo(-18.7, 1);
    expect(fx.latestAnalysisVersion).toBeGreaterThanOrEqual(1);
    const v1Id = (await ds.query('SELECT id FROM alert_analyses WHERE alert_id = ? AND version = 1', [fx.id]))[0].id; // by id: the paged history may bury v1 under developer versions
    const v1 = (await http.get(`/api/v1/alerts/${fx.id}/analyses/${v1Id}`).set(bearer(dtAdmin)).expect(200)).body;
    // DTSOLAR's alert is AUTHORED (F4d): its pinned analysis is fixture text; detector-produced evidence is asserted on the org-A alert in 'analysis' below.
    expect(v1).toMatchObject({ analyzerVersion: 'fixture-v1', causeCode: 'soiling' });
    expect(v1.explanation).toContain(formatVi(18.7, 1));
    // the seeded alert is stamped at real time but this suite's clock is frozen in the past: backdate it for the snapshot KPI, then restore
    const orig = (await ds.query("SELECT id, detected_at d FROM alerts WHERE fixture_key = 'alert-la1-output-drop' AND organization_id = (SELECT id FROM organizations WHERE code = 'DTSOLAR')"))[0];
    await ds.query('UPDATE alerts SET detected_at = ? WHERE id = ?', ['2026-06-15 02:00:00', orig.id]);
    let dash;
    try { dash = (await http.get('/api/v1/dashboard').set(bearer(dtAdmin)).expect(200)).body; } finally { await ds.query('UPDATE alerts SET detected_at = ? WHERE id = ?', [orig.d, orig.id]); }
    expect(dash.kpis.openIncidents).toBeGreaterThanOrEqual(1);
    expect(dash.aiSuggestion).toMatchObject({ siteId: expect.stringMatching(/^\d+$/), alertId: expect.stringMatching(/^\d+$/), analysisId: expect.stringMatching(/^\d+$/) });
    expect(dash.recentAlerts.every((a: { id: string }) => /^\d+$/.test(a.id))).toBe(true);
  });
});

describe('analysis', () => {
  it('POST /alerts/:id/analysis persists v1 with measured evidence, coverage, window, >= 3 numbered steps; every explanation number comes from evidence', async () => {
    const r = await analyze(A.token, alertA.id).expect(200);
    const an = r.body;
    expect(an).toMatchObject({ alertId: alertA.id, version: 1, simulated: true, analyzerVersion: 'rules-v1', generatedBy: 'rules-v1' });
    expect(an.id).toMatch(/^\d+$/);
    expect(an.confidence).toBeGreaterThan(0);
    expect(an.confidence).toBeLessThanOrEqual(1);
    expect(an.confidencePct).toBe(Math.round(an.confidence * 100));
    expect(an.recommendations.length).toBeGreaterThanOrEqual(3);
    expect(an.recommendations.map((x: { step: number }) => x.step)).toEqual(an.recommendations.map((_: unknown, i: number) => i + 1));
    expect(an.recommendedActions).toEqual(an.recommendations.map((x: { text: string }) => x.text));
    expect(an.window).toMatchObject({ date: TODAY, timezone: 'UTC+7' });
    expect(an.coverage).toMatchObject({ currentPct: 100, baselineDays: 7 });
    const keys = an.evidence.map((e: { key: string }) => e.key);
    expect(keys).toEqual(expect.arrayContaining(['inverter_energy', 'peer_energy', 'irradiation', 'inverter_temperature']));
    for (const e of an.evidence) {
      expect(e).toMatchObject({ unit: expect.any(String), metric: expect.any(String), window: an.window, coveragePct: expect.any(Number) });
      expect(e.coveragePct).toBeGreaterThanOrEqual(90);
    }
    const en = an.evidence.find((e: { key: string }) => e.key === 'inverter_energy');
    expect(en.baseline).toBeCloseTo(alertA.baselineValue, 2);
    expect(en.current).toBeCloseTo(alertA.currentValue, 2);
    // numbers in the explanation come from evidence
    const allowed = new Set<string>();
    for (const e of an.evidence) for (const d of [0, 1, 2, 3]) for (const v of [e.baseline, e.current, Math.abs(e.current - e.baseline), Math.abs(e.changePercent ?? 0), e.coveragePct]) allowed.add(formatVi(v, d));
    allowed.add(formatVi(an.confidencePct, 0));
    const text = (an.explanation as string).split('INV').join('').split(/[A-Za-z]-?\d+/).join(''); // device codes carry digits
    for (const n of text.match(/\d{1,3}(?:\.\d{3})*(?:,\d+)?/g) ?? []) expect(allowed).toContain(n);
    expect(an.explanation).toContain(formatVi(alertA.dropPercent, 1));
    // simulated drop inverter runs hot, peers are fine, irradiation unchanged -> thermal
    expect(an.causeCode).toBe('thermal_derating');
  });

  it('same inputs return the latest version (no new row); changed inputs create a NEW version; old versions stay; the alert exposes the latest id', async () => {
    const v1 = (await http.get(`/api/v1/alerts/${alertA.id}/analyses`).set(bearer(A.token)).expect(200)).body.items[0];
    const again = (await analyze(A.token, alertA.id).expect(200)).body;
    expect(again.id).toBe(v1.id);
    expect(again.version).toBe(1);
    await Promise.all([analyze(A.token, alertA.id), analyze(A.token, alertA.id)]); // concurrent identical runs: still one row
    expect(Number((await ds.query('SELECT COUNT(*) n FROM alert_analyses WHERE alert_id = ?', [alertA.id]))[0].n)).toBe(1);
    // a later re-detection with identical measurements is NOT a changed input (lastDetectedAt is not hashed)
    await ds.query('UPDATE alerts SET last_detected_at = DATE_ADD(last_detected_at, INTERVAL 1 MINUTE) WHERE id = ?', [alertA.id]);
    expect((await analyze(A.token, alertA.id).expect(200)).body.id).toBe(v1.id);
    const devId = (await ds.query('SELECT device_id d FROM alerts WHERE id = ?', [alertA.id]))[0].d;
    await ds.query('UPDATE devices SET serial = ? WHERE id = ?', [`SN-RENAMED-${Date.now()}`, devId]); // device code changes without re-detection
    const v2 = (await analyze(A.token, alertA.id).expect(200)).body;
    await ds.query('UPDATE devices SET serial = ? WHERE id = ?', [`SN-RENAMED2-${Date.now()}`, devId]);
    const v3 = (await analyze(A.token, alertA.id).expect(200)).body;
    expect([v1.version, v2.version, v3.version]).toEqual([1, 2, 3]);
    expect(new Set([v1.id, v2.id, v3.id]).size).toBe(3);
    const all = (await http.get(`/api/v1/alerts/${alertA.id}/analyses`).set(bearer(A.token)).expect(200)).body;
    expect(all).toMatchObject({ total: 3, page: 1, pageSize: 20 });
    expect(all.items.map((a: { version: number }) => a.version)).toEqual([3, 2, 1]);
    const old = (await http.get(`/api/v1/alerts/${alertA.id}/analyses/${v1.id}`).set(bearer(A.token)).expect(200)).body;
    expect(old).toEqual(v1); // immutable
    const got = (await http.get(`/api/v1/alerts/${alertA.id}`).set(bearer(A.token)).expect(200)).body as AlertDto;
    expect(got).toMatchObject({ latestAnalysisId: v3.id, latestAnalysisVersion: 3 });
    const listed = (await http.get(`/api/v1/alerts?siteId=${siteA.id}`).set(bearer(A.token)).expect(200)).body.items[0] as AlertDto;
    expect(listed.latestAnalysisId).toBe(v3.id);
    const p = (await http.get(`/api/v1/alerts/${alertA.id}/analyses?pageSize=2&page=2`).set(bearer(A.token)).expect(200)).body;
    expect([p.items.length, p.total, p.items[0].version]).toEqual([1, 3, 1]);
    await http.get(`/api/v1/alerts/${alertA.id}/analyses?pageSize=101`).set(bearer(A.token)).expect(400);
    await http.get(`/api/v1/alerts/${alertA.id}/analyses/abc`).set(bearer(A.token)).expect(404);
  });

  it('the dashboard now shows the real alert, the open-incident KPI and the AI hint', async () => {
    const d = (await http.get('/api/v1/dashboard').set(bearer(A.token)).expect(200)).body;
    expect(d.kpis.openIncidents).toBeGreaterThanOrEqual(3);
    expect(d.recentAlerts.length).toBeGreaterThanOrEqual(1);
    expect(d.recentAlerts[0]).toMatchObject({ id: expect.stringMatching(/^\d+$/), plantId: expect.any(String), severity: expect.any(String), occurredAt: expect.any(String), status: 'mo', simulated: true });
    expect(d.aiSuggestion).toMatchObject({ alertId: expect.stringMatching(/^\d+$/), analysisId: expect.stringMatching(/^\d+$/), siteId: expect.stringMatching(/^\d+$/) });
    expect(d.aiSuggestion.headline).toContain('giảm hiệu suất');
    expect(d.aiSuggestion.recommendation.length).toBeGreaterThan(0);
    expect((await http.get('/api/v1/dashboard').set(bearer(B.token)).expect(200)).body).toMatchObject({ recentAlerts: [], aiSuggestion: null, kpis: { openIncidents: 0 } });
  });

  it('an analysis refuses to read a site that is regenerating (409), then works again', async () => {
    await setState(siteA.id, 'pending');
    await analyze(A.token, alertA.id).expect(409);
    await setState(siteA.id, 'ready');
    await analyze(A.token, alertA.id).expect(200);
  });
});

describe('tenancy', () => {
  it('cross-tenant read/patch/analysis/analyses/detect are all 404 and the foreign analysis id never resolves', async () => {
    const sB = await mkSite(B);
    const aB = (await detectOk(B, sB.id)).created[0];
    const anA = (await http.get(`/api/v1/alerts/${alertA.id}/analyses`).set(bearer(A.token)).expect(200)).body.items[0] as { id: string };
    await http.get(`/api/v1/alerts/${alertA.id}`).set(bearer(B.token)).expect(404);
    await http.patch(`/api/v1/alerts/${alertA.id}`).set(bearer(B.token)).send({ seen: true }).expect(404);
    await analyze(B.token, alertA.id).expect(404);
    await http.get(`/api/v1/alerts/${alertA.id}/analyses`).set(bearer(B.token)).expect(404);
    await http.get(`/api/v1/alerts/${alertA.id}/analyses/${anA.id}`).set(bearer(B.token)).expect(404);
    await http.get(`/api/v1/alerts/${aB.id}/analyses/${anA.id}`).set(bearer(B.token)).expect(404); // own alert, foreign analysis id
    await http.get(`/api/v1/alerts?siteId=${siteA.id}`).set(bearer(B.token)).expect(200).expect((r) => expect(r.body.total).toBe(0));
    expect((await http.get(`/api/v1/alerts/${aB.id}`).set(bearer(A.token))).status).toBe(404);
    await http.get(`/api/v1/alerts/${alertA.id}`).set(bearer(A.token)).expect(200);
  });
});

describe('repairs (review round 1)', () => {
  it('1: analysis never mixes simulation revisions (409 after a regeneration, fine after re-detection)', async () => {
    const t = await signup();
    const s = await mkSite(t);
    const al = (await detectOk(t, s.id)).created[0];
    await analyze(t.token, al.id).expect(200);
    await ds.query('UPDATE site_simulations SET revision = revision + 1 WHERE site_id = ?', [s.id]); // a regeneration completed after detection
    const r = await analyze(t.token, al.id).expect(409);
    expect(r.body.message).toContain('chạy phát hiện lại');
    expect(Number((await ds.query('SELECT COUNT(*) n FROM alert_analyses WHERE alert_id = ?', [al.id]))[0].n)).toBe(1);
    await detectOk(t, s.id); // re-detect under the new revision
    expect((await analyze(t.token, al.id).expect(200)).body.version).toBe(2);
  });

  it('2: an older evaluation persisted after a newer one never moves the alert backwards', async () => {
    const t = await signup();
    const later = new Date(FIXED.getTime() + 3_600_000);
    const s = await mkSite(t, { genNow: later });
    NOW = later;
    const first = (await detectOk(t, s.id)).created[0];
    NOW = FIXED; // the "slower" request carries the earlier clock and lands last
    const r = await detectOk(t, s.id);
    NOW = FIXED;
    expect(r.updated).toEqual([]);
    expect(r.unchanged[0]).toMatchObject({ id: first.id, lastDetectedAt: later.toISOString(), coverage: first.coverage, currentValue: first.currentValue });
    const row = (await ds.query('SELECT last_detected_at, current_slots FROM alerts WHERE id = ?', [first.id]))[0];
    expect(new Date(row.last_detected_at).toISOString()).toBe(later.toISOString());
    expect(row.current_slots).toBe(first.coverage.currentSlots);
  });

  it('3: the detect response keeps latestAnalysisId/Version', async () => {
    const t = await signup();
    const s = await mkSite(t);
    const al = (await detectOk(t, s.id)).created[0];
    const an = (await analyze(t.token, al.id).expect(200)).body;
    const r = await detectOk(t, s.id);
    expect(r.unchanged[0]).toMatchObject({ id: al.id, latestAnalysisId: an.id, latestAnalysisVersion: 1 });
  });

  it('6: detect cooldown (30 s, wall clock): no recompute, no write; after the window it evaluates again', async () => {
    const t = await signup();
    const s = await mkSite(t);
    detection.cooldownMs = 30_000;
    let wall = Date.now();
    detection.wall = () => wall;
    try {
      const first = await detectOk(t, s.id);
      expect(first.created).toHaveLength(1);
      await ds.query('UPDATE alerts SET drop_pct = 1, updated_at = updated_at WHERE site_id = ?', [s.id]); // would be "updated" by a real evaluation
      wall += 10_000; // business time is NOT advanced: only the wall clock throttles
      const cd = await detectOk(t, s.id);
      expect(cd).toMatchObject({ cooldown: true, created: [], updated: [], evaluatedAt: first.evaluatedAt });
      expect(cd.unchanged.map((a) => a.id)).toEqual([first.created[0].id]);
      expect(Number((await ds.query('SELECT drop_pct FROM alerts WHERE site_id = ?', [s.id]))[0].drop_pct)).toBe(1); // untouched
      wall += 21_000;
      const after = await detectOk(t, s.id);
      expect(after.cooldown).toBeUndefined();
      expect(after.updated).toHaveLength(1);
    } finally { detection.cooldownMs = 0; detection.wall = () => Date.now(); NOW = FIXED; }
  });
});

describe('repairs (review round 2)', () => {
  type Spy = jest.SpyInstance;
  it('2: revision orders snapshots first: newer revision + earlier clock applies; older revision + later clock is rejected (and not cached)', async () => {
    const t = await signup();
    const later = new Date(FIXED.getTime() + 3_600_000);
    const s = await mkSite(t, { genNow: later });
    NOW = later;
    const first = (await detectOk(t, s.id)).created[0];
    const rev0 = Number((await ds.query('SELECT revision r FROM site_simulations WHERE site_id = ?', [s.id]))[0].r);
    // (a) a re-arm completed (revision + 1); the request carries an EARLIER clock but the newer revision -> applied
    await ds.query('UPDATE site_simulations SET revision = revision + 1 WHERE site_id = ?', [s.id]);
    NOW = FIXED;
    const a = await detectOk(t, s.id);
    expect(a.updated.map((x) => x.id)).toEqual([first.id]);
    let row = (await ds.query('SELECT sim_revision r, last_detected_at l, current_slots c FROM alerts WHERE id = ?', [first.id]))[0];
    expect([row.r, new Date(row.l).toISOString()]).toEqual([rev0 + 1, FIXED.toISOString()]);
    expect(row.c).toBeLessThan(first.coverage.currentSlots);
    // (b) the stored alert is from a NEWER revision than this evaluation, whose clock is later -> rejected, no cooldown recorded
    await ds.query('UPDATE alerts SET sim_revision = ? WHERE id = ?', [rev0 + 5, first.id]);
    NOW = later;
    detection.cooldownMs = 30_000;
    detection.wall = () => Date.now() + 60_000; // past the cooldown recorded by (a): the evaluation itself must be rejected
    try {
      const b = await detectOk(t, s.id);
      expect([b.created, b.updated]).toEqual([[], []]);
      expect(b.unchanged.map((x) => x.id)).toEqual([first.id]);
      row = (await ds.query('SELECT sim_revision r, last_detected_at l FROM alerts WHERE id = ?', [first.id]))[0];
      expect([row.r, new Date(row.l).toISOString()]).toEqual([rev0 + 5, FIXED.toISOString()]);
      expect((await detectOk(t, s.id)).cooldown).toBeUndefined(); // the rejected evaluation did not start a cooldown
    } finally { detection.cooldownMs = 0; detection.wall = () => Date.now(); NOW = FIXED; }
  });

  it('3: a re-arm (new revision) inside the cooldown window is evaluated, not served from cache', async () => {
    const t = await signup();
    const s = await mkSite(t);
    detection.cooldownMs = 30_000;
    try {
      await detectOk(t, s.id);
      expect((await detectOk(t, s.id)).cooldown).toBe(true);
      await ds.query('UPDATE site_simulations SET revision = revision + 1 WHERE site_id = ?', [s.id]);
      const r = await detectOk(t, s.id);
      expect(r.cooldown).toBeUndefined();
      expect(Number((await ds.query('SELECT sim_revision r FROM alerts WHERE site_id = ?', [s.id]))[0].r)).toBe(Number((await ds.query('SELECT revision r FROM site_simulations WHERE site_id = ?', [s.id]))[0].r));
    } finally { detection.cooldownMs = 0; }
  });

  it('3: concurrent detects of one site share ONE evaluation', async () => {
    const t = await signup();
    const s = await mkSite(t);
    const svc = detection as unknown as { compare: Compare };
    const orig = svc.compare.bind(detection);
    const spy: Spy = jest.spyOn(svc, 'compare').mockImplementation((...a: Parameters<Compare>) => orig(...a));
    spies.push(spy);
    await detectOk(t, s.id);
    const single = spy.mock.calls.length;
    expect(single).toBeGreaterThan(0);
    spy.mockClear();
    const rs = await Promise.all([detect(t.token, s.id), detect(t.token, s.id), detect(t.token, s.id), detect(t.token, s.id)]);
    expect(rs.every((r) => r.status === 200)).toBe(true);
    expect(spy.mock.calls.length).toBe(single); // 4 concurrent callers, one evaluation
    expect(await countAlerts(s.id)).toBe(1);
    expect((detection as unknown as { inflight: Map<string, unknown> }).inflight.size).toBe(0); // cleaned up
  });
});

describe('soft-deleted site', () => {
  it('its alerts disappear from list, KPI, dashboard and detail (404) and detection of it is 404', async () => {
    const t = await signup();
    const s = await mkSite(t);
    const al = (await detectOk(t, s.id)).created[0];
    await analyze(t.token, al.id).expect(200);
    const dash = async () => (await http.get('/api/v1/dashboard').set(bearer(t.token)).expect(200)).body;
    expect(await dash()).toMatchObject({ kpis: { openIncidents: 1 }, aiSuggestion: { alertId: al.id } });
    await http.delete(`/api/v1/sites/${s.id}`).set(bearer(t.token)).expect(204);
    expect((await http.get('/api/v1/alerts').set(bearer(t.token)).expect(200)).body).toMatchObject({ total: 0, items: [], summary: { open: 0 } });
    expect(await dash()).toMatchObject({ kpis: { openIncidents: 0 }, recentAlerts: [], aiSuggestion: null });
    await http.get(`/api/v1/alerts/${al.id}`).set(bearer(t.token)).expect(404);
    await analyze(t.token, al.id).expect(404);
    await detect(t.token, s.id).expect(404);
  });
});

describe('permission migration', () => {
  it('is idempotent and tracks ROLE_PERMISSIONS; signup defaults include alerts:write', async () => {
    const qr = ds.createQueryRunner();
    const org = A.org;
    await ds.query("UPDATE roles SET permissions = JSON_REMOVE(permissions, JSON_UNQUOTE(JSON_SEARCH(permissions, 'one', 'alerts:write'))) WHERE organization_id = ? AND code IN ('MANAGER', 'OWNER')", [org]);
    const mig = new AlertsPermissions1796808098485();
    await mig.up(qr);
    await mig.up(qr);
    for (const role of Object.values(RoleCode)) {
      const [r] = await ds.query('SELECT permissions FROM roles WHERE organization_id = ? AND code = ?', [org, role]);
      const perms: string[] = typeof r.permissions === 'string' ? JSON.parse(r.permissions) : r.permissions;
      expect([...perms].sort()).toEqual([...ROLE_PERMISSIONS[role]].sort());
    }
    await qr.release();
    const me = (await http.get('/api/v1/auth/me').set(bearer(B.token)).expect(200)).body;
    expect(JSON.stringify(me)).toContain('alerts:write');
  });
});

describe('alert types, detail, evidenceSummary, lastDetectionAt (F1)', () => {
  let C: Tenant;
  let siteC: Awaited<ReturnType<typeof mkSite>>;
  const ids: Record<string, string> = {};
  /** An authored alert (what the F4d seed writes): raw insert, `device` null = site-level. */
  async function author(key: string, type: AlertType, detail: AlertDetail, opts: { device?: string | null; severity?: string; date?: string } = {}) {
    const device = opts.device === undefined ? siteC.devices[0].id : opts.device;
    const date = opts.date ?? '2026-06-10';
    const r = await ds.query(
      "INSERT INTO alerts (organization_id, site_id, device_id, type, severity, status, title, description, window_date, window_end, detected_at, last_detected_at, drop_pct, baseline_value, current_value, unit, threshold_pct, expected_slots, current_slots, baseline_days, fixture_key, detail, simulated) VALUES (?, ?, ?, ?, ?, 'mo', 'T', 'D', ?, '2026-06-10 03:00:00', '2026-06-10 02:00:00', '2026-06-10 02:00:00', 0, 0, 0, 'kWh', 15, 0, 0, 0, ?, ?, 1)",
      [C.org, siteC.id, device, type, opts.severity ?? 'cao', date, `fx-${key}-${C.org}`, JSON.stringify(detail)],
    );
    ids[key] = String(r.insertId);
    return ids[key];
  }

  beforeAll(async () => {
    C = await signup();
    siteC = await mkSite(C, { generate: false });
    await author('off', 'inverter_offline', { type: 'inverter_offline', deviceCode: 'INV-03', durationMinutes: 15, exceeds: true });
    await author('temp', 'high_temperature', { type: 'high_temperature', deviceCode: 'INV-01', temperatureC: 78, thresholdC: 75 });
    await author('maint', 'scheduled_maintenance', { type: 'scheduled_maintenance', dueInDays: 3 }, { device: null }); // site-level
    await author('drop', 'output_drop', { type: 'output_drop', dropPercent: 18.7, baselineDays: 7 });
  }, 60000);

  it('GET /alerts has lastDetectionAt null before any run, then the run clock time; a cooldown/rejected run and an older clock never move it', async () => {
    const before = (await http.get('/api/v1/alerts').set(bearer(C.token)).expect(200)).body as AlertListResponse;
    expect(before.lastDetectionAt).toBeNull();
    await detectOk(C, siteC.id);
    const after = (await http.get('/api/v1/alerts').set(bearer(C.token)).expect(200)).body as AlertListResponse;
    expect(after.lastDetectionAt).toBe(FIXED.toISOString());
    const older = NOW;
    NOW = new Date(FIXED.getTime() - 3_600_000);
    try { await detectOk(C, siteC.id); } finally { NOW = older; }
    expect(((await http.get('/api/v1/alerts').set(bearer(C.token)).expect(200)).body as AlertListResponse).lastDetectionAt).toBe(FIXED.toISOString());
    // another org reports its own column, not ours
    const bOwn = (await ds.query('SELECT last_detection_at d FROM organizations WHERE id = ?', [B.org]))[0].d as Date | null;
    expect(((await http.get('/api/v1/alerts').set(bearer(B.token)).expect(200)).body as AlertListResponse).lastDetectionAt).toBe(bOwn ? bOwn.toISOString() : null);
  });

  it('each new type round-trips with its detail (list + detail), site-level alert has deviceId/deviceCode null', async () => {
    const list = (await http.get('/api/v1/alerts?pageSize=100').set(bearer(C.token)).expect(200)).body as AlertListResponse;
    const by = (key: string) => list.items.find((a) => a.id === ids[key]) as AlertDto;
    expect(by('off')).toMatchObject({ type: 'inverter_offline', detail: { type: 'inverter_offline', deviceCode: 'INV-03', durationMinutes: 15, exceeds: true }, simulated: true });
    expect(by('temp')).toMatchObject({ type: 'high_temperature', detail: { type: 'high_temperature', deviceCode: 'INV-01', temperatureC: 78, thresholdC: 75 } });
    expect(by('maint')).toMatchObject({ type: 'scheduled_maintenance', detail: { type: 'scheduled_maintenance', dueInDays: 3 }, deviceId: null, deviceCode: null, siteId: siteC.id });
    expect(by('drop').detail).toEqual({ type: 'output_drop', dropPercent: 18.7, baselineDays: 7 });
    expect(formatAlertTypeWithDetail(by('off').type, by('off').detail)).toBe('Mất kết nối inverter (INV-03, > 15 phút)');
    for (const k of ['off', 'temp', 'maint', 'drop']) {
      const one = (await http.get(`/api/v1/alerts/${ids[k]}`).set(bearer(C.token)).expect(200)).body as AlertDto;
      expect(one).toEqual(by(k));
    }
    const only = (await http.get('/api/v1/alerts?type=high_temperature').set(bearer(C.token)).expect(200)).body as AlertListResponse;
    expect(only.items.map((a) => a.id)).toEqual([ids.temp]);
    await http.get('/api/v1/alerts?type=nope').set(bearer(C.token)).expect(400);
  });

  it('detected output_drop rows carry detail {dropPercent, baselineDays}', async () => {
    const mine = (await http.get(`/api/v1/alerts?siteId=${siteC.id}&type=output_drop&pageSize=100`).set(bearer(C.token)).expect(200)).body as AlertListResponse;
    const detected = mine.items.find((a) => a.fixtureKey === null);
    // site C has no telemetry (generate: false) so nothing is detected: the authored row is the only one
    expect(detected).toBeUndefined();
    const a = alertA;
    expect(a.detail).toEqual({ type: 'output_drop', dropPercent: a.dropPercent, baselineDays: 7 });
    await ds.query('UPDATE alerts SET detail = NULL WHERE id = ?', [a.id]); // an old row: detail derived from the drop columns
    expect(((await http.get(`/api/v1/alerts/${a.id}`).set(bearer(A.token)).expect(200)).body as AlertDto).detail).toEqual({ type: 'output_drop', dropPercent: a.dropPercent, baselineDays: 7 });
  });

  it('analysis of the new types: fixture-v1 with evidenceSummary, confidence, analyzerVersion (also site-level); versions list repeats it', async () => {
    for (const k of ['off', 'temp', 'maint']) {
      const an = (await analyze(C.token, ids[k]).expect(200)).body as AlertAnalysisDto;
      expect(an).toMatchObject({ alertId: ids[k], version: 1, analyzerVersion: 'fixture-v1', simulated: true });
      expect(an.evidenceSummary.length).toBeGreaterThan(0);
      expect(an.confidence).toBeGreaterThan(0);
      expect(an.recommendations.length).toBeGreaterThanOrEqual(3);
      expect((await analyze(C.token, ids[k]).expect(200)).body.id).toBe(an.id); // same input = same version
      const listed = (await http.get(`/api/v1/alerts/${ids[k]}/analyses`).set(bearer(C.token)).expect(200)).body.items as AlertAnalysisDto[];
      expect(listed[0]).toMatchObject({ evidenceSummary: an.evidenceSummary, confidence: an.confidence, analyzerVersion: 'fixture-v1' });
      expect(((await http.get(`/api/v1/alerts/${ids[k]}`).set(bearer(C.token)).expect(200)).body as AlertDto).latestAnalysisId).toBe(an.id);
    }
  });

  it('the output_drop analysis also has evidenceSummary (rules-v1) and its flow is unchanged', async () => {
    const an = (await analyze(A.token, alertA.id).expect(200)).body as AlertAnalysisDto;
    expect(an.analyzerVersion).toBe('rules-v1');
    expect(an.evidenceSummary).toContain(formatVi(Math.abs(an.evidence[0].changePercent as number), 1));
    expect(an.evidenceSummary).not.toContain('Kết luận');
    expect(an.evidence.length).toBeGreaterThanOrEqual(1);
  });

  it('a DB row written before F1 (no evidence_summary) reads back with evidenceSummary = explanation', async () => {
    const an = (await analyze(A.token, alertA.id).expect(200)).body as AlertAnalysisDto;
    await ds.query('UPDATE alert_analyses SET evidence_summary = NULL WHERE id = ?', [an.id]);
    const got = (await http.get(`/api/v1/alerts/${alertA.id}/analyses/${an.id}`).set(bearer(A.token)).expect(200)).body as AlertAnalysisDto;
    expect(got.evidenceSummary).toBe(got.explanation);
  });

  it('org isolation: the other tenant sees none of them and gets 404 on detail, patch, analysis, analyses', async () => {
    const list = (await http.get('/api/v1/alerts?pageSize=100').set(bearer(B.token)).expect(200)).body as AlertListResponse;
    expect(list.items.some((a) => Object.values(ids).includes(a.id))).toBe(false);
    for (const k of ['off', 'maint']) {
      await http.get(`/api/v1/alerts/${ids[k]}`).set(bearer(B.token)).expect(404);
      await http.patch(`/api/v1/alerts/${ids[k]}`).set(bearer(B.token)).send({ seen: true }).expect(404);
      await analyze(B.token, ids[k]).expect(404);
      await http.get(`/api/v1/alerts/${ids[k]}/analyses`).set(bearer(B.token)).expect(404);
    }
  });

  it('the new alerts count in the summary and the dashboard stays valid with a site-level alert', async () => {
    const list = (await http.get('/api/v1/alerts').set(bearer(C.token)).expect(200)).body as AlertListResponse;
    expect(list.summary.open).toBeGreaterThanOrEqual(4);
    const dash = (await http.get('/api/v1/dashboard').set(bearer(C.token)).expect(200)).body;
    expect(dash.recentAlerts.length).toBeGreaterThanOrEqual(4);
  });

  it('dashboard AI suggestion stays an output_drop drop sentence even when a higher-severity inverter_offline alert has an analysis', async () => {
    await analyze(A.token, alertA.id).expect(200);
    await ds.query("UPDATE alerts SET severity = 'thap' WHERE id = ?", [alertA.id]);
    await analyze(C.token, ids.off).expect(200); // `off` is severity cao
    const s = (await http.get('/api/v1/dashboard').set(bearer(C.token)).expect(200)).body.aiSuggestion;
    expect(s === null || (s.alertId !== ids.off && !/INV-03/.test(s.detail))).toBe(true);
    const a = (await http.get('/api/v1/dashboard').set(bearer(A.token)).expect(200)).body.aiSuggestion;
    expect(a).toMatchObject({ alertId: alertA.id });
    expect(a.detail).toContain('thấp hơn');
  });

  it('migration AlertTypesDetail: down refuses while site-level alerts exist (nothing changed); reverts cleanly without them and re-applies', async () => {
    const qr = ds.createQueryRunner();
    const mig = new AlertTypesDetail1796812621956();
    const n = Number((await ds.query('SELECT COUNT(*) n FROM alerts WHERE device_id IS NULL'))[0].n);
    expect(n).toBeGreaterThan(0);
    await expect(mig.down(qr)).rejects.toThrow(`Cannot revert AlertTypesDetail: ${n} site-level alerts exist`);
    expect(await ds.query("SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'alerts' AND COLUMN_NAME = 'detail'")).toHaveLength(1);
    await ds.query('UPDATE alerts SET device_id = ? WHERE device_id IS NULL', [siteC.devices[0].id]); // reassigned
    const kept = Number((await ds.query('SELECT COUNT(*) n FROM alerts WHERE device_id IS NOT NULL'))[0].n);
    await mig.down(qr);
    try {
      const cols = await ds.query("SELECT COLUMN_NAME c, IS_NULLABLE n FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'alerts' AND COLUMN_NAME IN ('device_id', 'detail')");
      expect(cols).toEqual([{ c: 'device_id', n: 'NO' }]);
      expect(Number((await ds.query('SELECT COUNT(*) n FROM alerts'))[0].n)).toBe(kept);
      expect(await ds.query("SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'organizations' AND COLUMN_NAME = 'last_detection_at'")).toHaveLength(0);
    } finally {
      await mig.up(qr);
      await qr.release();
    }
    const cols = await ds.query("SELECT COLUMN_NAME c FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND ((TABLE_NAME = 'alerts' AND COLUMN_NAME = 'detail') OR (TABLE_NAME = 'alert_analyses' AND COLUMN_NAME = 'evidence_summary') OR (TABLE_NAME = 'organizations' AND COLUMN_NAME = 'last_detection_at'))");
    expect(cols).toHaveLength(3);
  });
});
