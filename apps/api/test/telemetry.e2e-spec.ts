import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { Queue, type Job } from 'bullmq';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { ROLE_PERMISSIONS, RoleCode } from '@dt/shared';
import { AppModule } from '../src/app.module';
import { setupApp } from '../src/app.setup';
import { AppConfig } from '../src/config/config.module';
import { loadEnv, readEnv } from '../src/config/env';
import { MONITORING_GRANTS, MonitoringPermissions1796800050002 } from '../src/database/migrations/1796800050002-MonitoringPermissions';
import { runSeed } from '../src/database/seeds/seed';
import { MAX_SYNC_ROWS } from '../src/modules/telemetry/telemetry.service';
import * as generatorModule from '../src/modules/telemetry/telemetry.generator';
import { Clock } from '../src/core/clock';
import { TelemetryQueue } from '../src/modules/telemetry/telemetry.queue';
import { JOB_GENERATE_SITE, TELEMETRY_QUEUE } from '../src/modules/telemetry/telemetry.constants';
import { generateSite } from '../src/modules/telemetry/telemetry.generator';
import { TelemetryProcessor } from '../src/modules/telemetry/telemetry.processor';
import { inverterTrailingComparison } from '../src/modules/telemetry/trailing-comparison';
import { addDays, localDateOf, localDayStart, sqlDateTime } from '../src/modules/telemetry/time';
import Redis from 'ioredis';
import { bearer, loginToken, purgeOwnQueueKeys } from './helpers';

loadEnv();
let app: INestApplication;
let http: ReturnType<typeof request>;
let ds: DataSource;
let queue: Queue;
let processor: TelemetryProcessor;
let dtAdmin: string;
let dtViewer: string;
const created: string[] = [];
const uniq = () => `T${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`.toUpperCase();
const serial = () => `SN-${Math.random().toString(36).slice(2, 10)}`.toUpperCase();
/** All business time in this file is FIXED: no assertion depends on the wall clock or the time of day (16:00 local). */
const FIXED = new Date('2026-06-15T09:00:00Z');
const TODAY = () => localDateOf(FIXED);
const YESTERDAY = () => addDays(TODAY(), -1);

interface Tenant { token: string; org: string; customer: string }
async function signup(): Promise<Tenant> {
  const code = uniq(); created.push(code);
  const res = await http.post('/api/v1/auth/signup').send({ organizationName: 'Công ty TL', organizationCode: code, fullName: 'Chủ', email: 'o@tl.vn', password: 'matkhau123' }).expect(201);
  const token = res.body.accessToken as string;
  const org = String((await ds.query('SELECT id FROM organizations WHERE code = ?', [code]))[0].id);
  const customer = (await http.post('/api/v1/customers').set(bearer(token)).send({ name: 'KH tele' }).expect(201)).body.id as string;
  return { token, org, customer };
}
const inverters = (n: number) => Array.from({ length: n }, () => ({ type: 'inverter', vendor: 'growatt', serial: serial(), ratedKw: 100 }));
async function mkSite(t: Tenant, devices: object[], extra: Record<string, unknown> = {}) {
  const res = await http.post('/api/v1/sites').set(bearer(t.token)).send({ customerId: t.customer, name: `Site ${uniq()}`, capacityKwp: 300, connectorVendor: 'growatt', devices, ...extra }).expect(201);
  return res.body as { id: string; devices: { id: string; type: string; serial: string }[] };
}
const fullDevices = () => [...inverters(3), { type: 'meter', vendor: 'growatt', serial: serial() }, { type: 'datalogger', vendor: 'growatt', serial: serial() }];
const gen = (t: Tenant, siteId: string, opts: { now?: Date; fromDate?: string } = {}) => generateSite(ds, t.org, siteId, { now: FIXED, ...opts });
const jobOf = (t: Tenant, siteId: string, extra: object = {}) => ({ id: `t-${Math.random()}`, name: JOB_GENERATE_SITE, data: { siteId, organizationId: t.org, ...extra } }) as unknown as Job;
const counts = async (siteId: string) => {
  const one = async (t: string) => Number((await ds.query(`SELECT COUNT(*) n FROM \`${t}\` WHERE site_id = ?`, [siteId]))[0].n);
  return { samples: await one('telemetry_samples'), weather: await one('site_weather_samples'), daily: await one('telemetry_daily') };
};
const monitoring = (t: string, siteId: string, q: string) => http.get(`/api/v1/sites/${siteId}/monitoring${q}`).set(bearer(t));
const simulateRaw = (t: string, siteId: string, body: object = {}) => http.post(`/api/v1/sites/${siteId}/telemetry/simulate`).set(bearer(t)).send(body);
/** Same, with the per-site cooldown cleared first (the cooldown has its own test). */
const simulate = (t: string, siteId: string, body: object = {}) => ({
  expect: async (status: number) => { if (/^\d+$/.test(siteId)) await ds.query('UPDATE site_simulations SET last_simulate_at = NULL WHERE site_id = ?', [siteId]); return simulateRaw(t, siteId, body).expect(status); },
});
const affectedDrop = async (t: Tenant, site: { devices: { id: string; type: string }[] }, day: string) => {
  const inv = site.devices.filter((d) => d.type === 'inverter').sort((a, b) => (BigInt(a.id) < BigInt(b.id) ? -1 : 1)); // the generator orders by id
  const r = await inverterTrailingComparison(ds.manager, t.org, inv[Math.min(1, inv.length - 1)].id, day, FIXED);
  expect(r.status).toBe('ok');
  return r.changePercent as number;
};

let A: Tenant;
let B: Tenant;
let siteA: Awaited<ReturnType<typeof mkSite>>;
const spies: jest.SpyInstance[] = [];
afterEach(() => { while (spies.length) spies.pop()!.mockRestore(); });

beforeAll(async () => {
  process.env.AUTH_THROTTLE_LIMIT = '1000';
  const mod = await Test.createTestingModule({ imports: [AppModule] }).overrideProvider(Clock).useValue({ now: () => FIXED, snapshotNow: async () => FIXED, demoNow: async () => FIXED }).compile();
  app = mod.createNestApplication();
  setupApp(app);
  await app.init();
  await app.listen(0, '127.0.0.1'); // #112: loopback-only, see test/env.ts
  ds = app.get(DataSource);
  await runSeed(ds);
  http = request(app.getHttpServer());
  const { redis, queuePrefix } = readEnv();
  queue = new Queue(TELEMETRY_QUEUE, { connection: { host: redis.host, port: redis.port }, prefix: queuePrefix });
  // Redis is shared and outlives a dropped test DB: stale dedupe jobs (same site ids, other DB) would be reused. Drop finished/waiting ones.
  for (const j of await queue.getJobs(['completed', 'failed', 'waiting', 'delayed'], 0, 1000)) if (String(j.id).startsWith('telemetry-')) await j.remove().catch(() => undefined);
  processor = new TelemetryProcessor(app.get(AppConfig), ds, { now: () => FIXED } as unknown as Clock);
  dtAdmin = await loginToken(app, 'DTSOLAR', 'admin@dtsolar.vn');
  dtViewer = await loginToken(app, 'DTSOLAR', 'viewer@dtsolar.vn');
  A = await signup();
  B = await signup();
  siteA = await mkSite(A, fullDevices());
  await gen(A, siteA.id);
  // dashboard snapshot KPIs hide rows created after the (frozen) org clock: backdate this suite's site below FIXED
  await ds.query("UPDATE sites SET created_at = '2026-01-01 00:00:00' WHERE organization_id = ?", [A.org]);
}, 120000);
afterAll(async () => {
  const own = new Redis({ host: readEnv().redis.host, port: readEnv().redis.port });
  await purgeOwnQueueKeys(own, readEnv().queuePrefix);
  own.disconnect();
  for (const code of created) {
    const org = '(SELECT id FROM organizations WHERE code = ?)';
    for (const t of ['telemetry_samples', 'site_weather_samples', 'telemetry_daily', 'site_simulations', 'devices', 'sites', 'customers']) {
      await ds.query(`DELETE FROM ${t} WHERE organization_id = ${org}`, [code]).catch(() => undefined);
    }
    await ds.query('DELETE FROM organizations WHERE code = ?', [code]).catch(() => undefined);
  }
  await queue?.close();
  await app?.close();
});

describe('new-site auto generation (worker job)', () => {
  it('creating a site enqueues a job whose organizationId comes from the verified user; the processor generates 30 d samples + 12 months daily', async () => {
    const s = await mkSite(A, [...inverters(2), { type: 'meter', vendor: 'growatt', serial: serial() }]);
    const job = (await queue.getJob(`telemetry-generate-${s.id}`)) as Job;
    expect(job.name).toBe(JOB_GENERATE_SITE);
    expect(job.data).toMatchObject({ siteId: s.id, organizationId: A.org });
    expect((await ds.query('SELECT profile FROM site_simulations WHERE site_id = ?', [s.id]))[0].profile).toBe('output_drop'); // default scenario
    const res = (await processor.run(job)) as { samples: number };
    expect(res.samples).toBeGreaterThan(30 * 53 * 3 - 200);
    const c = await counts(s.id);
    expect(c.samples).toBe(res.samples);
    expect(c.daily).toBeGreaterThanOrEqual(360);
    const days = Number((await ds.query('SELECT COUNT(DISTINCT DATE(DATE_ADD(recorded_at, INTERVAL 7 HOUR))) n FROM telemetry_samples WHERE site_id = ?', [s.id]))[0].n);
    expect(days).toBeGreaterThanOrEqual(30);
    expect(await affectedDrop(A, s, TODAY())).toBeCloseTo(-18, 0);
  }, 60000);

  it('the profile can be chosen at creation (normal = no drop)', async () => {
    const s = await mkSite(A, inverters(2), { simulationProfile: 'normal' });
    await gen(A, s.id);
    expect((await ds.query('SELECT profile, anchor_date FROM site_simulations WHERE site_id = ?', [s.id]))[0]).toMatchObject({ profile: 'normal', anchor_date: null });
    expect(Math.abs(await affectedDrop(A, s, YESTERDAY()))).toBeLessThan(10);
    await http.post('/api/v1/sites').set(bearer(A.token)).send({ customerId: A.customer, name: 'x', capacityKwp: 1, simulationProfile: 'weird' }).expect(400);
  }, 60000);

  it('the worker never trusts the payload for tenancy: foreign org -> skipped, no org -> rejected', async () => {
    const before = await counts(siteA.id);
    const foreign = { id: 'x1', name: JOB_GENERATE_SITE, data: { siteId: siteA.id, organizationId: B.org } } as unknown as Job;
    expect(await processor.run(foreign)).toMatchObject({ skipped: expect.any(String) });
    await expect(processor.run({ id: 'x2', name: JOB_GENERATE_SITE, data: { siteId: siteA.id } } as unknown as Job)).rejects.toThrow(/organizationId/);
    await expect(processor.run({ id: 'x3', name: JOB_GENERATE_SITE, data: { siteId: 'abc', organizationId: A.org } } as unknown as Job)).rejects.toThrow(/invalid siteId/);
    expect(await counts(siteA.id)).toEqual(before);
    expect(Number((await ds.query('SELECT COUNT(*) n FROM telemetry_samples WHERE organization_id = ? AND site_id = ?', [B.org, siteA.id]))[0].n)).toBe(0);
  });

  it('refresh-all tops up every site under its own organization', async () => {
    const r = await processor.refreshAll(FIXED, [A.org, B.org]);
    expect(r.sites).toBeGreaterThanOrEqual(2);
    expect(Number((await ds.query('SELECT COUNT(*) n FROM telemetry_samples WHERE organization_id = ? AND site_id = ?', [B.org, siteA.id]))[0].n)).toBe(0);
  }, 90000);

  it('refresh-all heals a site whose creation enqueue was lost (no history) and a device added later', async () => {
    const lost = await mkSite(A, inverters(2)); // the job exists but no worker ran it: no history at all
    expect((await counts(lost.id)).samples).toBe(0);
    const added = await mkSite(A, inverters(1));
    await gen(A, added.id);
    const dev = (await http.post(`/api/v1/sites/${added.id}/devices`).set(bearer(A.token)).send({ type: 'inverter', vendor: 'growatt', serial: serial(), ratedKw: 100 }).expect(201)).body.id as string;
    const r = await processor.refreshAll(FIXED, [A.org]);
    expect(r.full).toBeGreaterThanOrEqual(2);
    const c = await counts(lost.id);
    expect(c.daily).toBeGreaterThanOrEqual(360);
    expect(c.samples).toBeGreaterThan(30 * 53);
    expect(Number((await ds.query('SELECT COUNT(*) n FROM telemetry_samples WHERE device_id = ?', [dev]))[0].n)).toBeGreaterThan(29 * 53); // 30-day backfill, not just 2 days
  }, 120000);

  it('refresh-all isolates a failing site: the others are still processed, the job fails at the end, logs carry only the site id', async () => {
    const bad = await mkSite(A, inverters(1));
    const good = await mkSite(A, inverters(1));
    const real = generatorModule.generateSite;
    const log = jest.spyOn((processor as unknown as { log: { error: (m: string) => void } }).log, 'error').mockImplementation(() => undefined);
    spies.push(log as unknown as jest.SpyInstance);
    spies.push(jest.spyOn(generatorModule, 'generateSite').mockImplementation((d, org, id, o, i) => (id === bad.id ? Promise.reject(new Error('boom secret=hunter2')) : real(d, org, id, o, i))));
    await expect(processor.refreshAll(FIXED, [A.org])).rejects.toThrow(/1 site\(s\) failed/);
    expect((await counts(good.id)).samples).toBeGreaterThan(0); // processed despite the failure before/after it
    expect(log).toHaveBeenCalledWith(expect.stringContaining(`site ${bad.id}`));
  }, 120000);
});

describe('idempotency', () => {
  it('rerunning the generator for the same clock keeps every row count (unique sample keys)', async () => {
    await gen(A, siteA.id);
    const before = await counts(siteA.id);
    await gen(A, siteA.id);
    await gen(A, siteA.id);
    expect(await counts(siteA.id)).toEqual(before);
    expect(before.samples).toBeGreaterThan(0);
  }, 60000);

  it('rerunning the seed does not change DTSOLAR row counts', async () => {
    const snap = async (max: string) => (await Promise.all(['telemetry_samples', 'site_weather_samples'].map(async (t) => Number((await ds.query(`SELECT COUNT(*) n FROM ${t} WHERE recorded_at <= ?`, [max]))[0].n)))).concat(Number((await ds.query('SELECT COUNT(*) n FROM telemetry_daily'))[0].n));
    const max = sqlDateTime(new Date((await ds.query('SELECT MAX(recorded_at) t FROM telemetry_samples'))[0].t));
    const before = await snap(max);
    await runSeed(ds);
    expect(await snap(max)).toEqual(before);
  }, 60000);
});

describe('aggregation rules (DB level)', () => {
  it('site energy = sum of INVERTER interval energy; the meter and the datalogger are excluded', async () => {
    const day = YESTERDAY();
    const from = sqlDateTime(localDayStart(day));
    const to = sqlDateTime(localDayStart(addDays(day, 1)));
    const sum = async (types: string) => Number((await ds.query(`SELECT SUM(s.energy_interval_kwh) e FROM telemetry_samples s JOIN devices d ON d.id = s.device_id WHERE s.site_id = ? AND d.type IN (${types}) AND s.recorded_at >= ? AND s.recorded_at < ?`, [siteA.id, from, to]))[0].e);
    const inv = await sum("'inverter'");
    const withMeter = await sum("'inverter','meter'");
    expect(withMeter).toBeGreaterThan(inv * 1.9); // the meter reads the same electrons again
    const daily = Number((await ds.query('SELECT energy_kwh e FROM telemetry_daily WHERE site_id = ? AND day = ?', [siteA.id, day]))[0].e);
    expect(daily).toBeCloseTo(inv, 1);
    const api = (await monitoring(A.token, siteA.id, `?range=day&date=${day}`).expect(200)).body;
    expect(api.kpis.energyKwh).toBeCloseTo(inv, 1);
    expect(api.inverters.reduce((t: number, i: { energyKwh: number }) => t + i.energyKwh, 0)).toBeCloseTo(inv, 0);
    expect(api.inverters).toHaveLength(3); // meter/datalogger are not in the inverter table
  });
  it('the cumulative counter is monotonic and equals offset + intervals', async () => {
    const rows = await ds.query('SELECT s.energy_interval_kwh i, s.energy_total_kwh t FROM telemetry_samples s JOIN devices d ON d.id = s.device_id WHERE s.site_id = ? AND d.id = ? ORDER BY s.recorded_at', [siteA.id, siteA.devices.find((d) => d.type === 'inverter')!.id]);
    for (let k = 1; k < rows.length; k++) {
      expect(Number(rows[k].t)).toBeGreaterThanOrEqual(Number(rows[k - 1].t));
      expect(Number(rows[k].t) - Number(rows[k - 1].t)).toBeCloseTo(Number(rows[k].i), 2);
    }
  });
});

describe('DTSOLAR fixture scenario', () => {
  // The seed anchors on the day it ran; its day before is a COMPLETE day whatever the time of day now, so the checks below
  // use `anchor - 1` (evaluated over the whole day) and never depend on the wall clock.
  const rows = () => ds.query("SELECT s.id, sim.anchor_date a, sim.profile, sim.drop_percent p FROM sites s JOIN site_simulations sim ON sim.site_id = s.id JOIN organizations o ON o.id = s.organization_id WHERE o.code = 'DTSOLAR' ORDER BY s.id");
  const dtOrg = async () => String((await ds.query("SELECT id FROM organizations WHERE code = 'DTSOLAR'"))[0].id);
  it('long-an-1 INV-02 is exactly -18,7 % on its fixture day (anchor - 1, complete day); INV-01 is not dropped', async () => {
    const la1 = (await ds.query("SELECT s.id, sim.anchor_date a, sim.drop_percent p FROM sites s JOIN site_simulations sim ON sim.site_id = s.id JOIN organizations o ON o.id = s.organization_id WHERE s.slug = 'long-an-1' AND o.code = 'DTSOLAR'"))[0];
    expect(Number(la1.p)).toBe(18.7);
    const day = addDays(localDateOf(new Date(la1.a)), -1);
    const devs = await ds.query("SELECT id, serial FROM devices WHERE site_id = ? AND type = 'inverter' ORDER BY id", [la1.id]);
    expect(devs[1].serial).toBe('LONG-AN-1-INV-02');
    const evalAt = new Date(localDayStart(addDays(day, 1)).getTime() + 1000);
    const drop = await inverterTrailingComparison(ds.manager, await dtOrg(), String(devs[1].id), day, evalAt);
    expect(drop.status).toBe('ok');
    expect((drop.changePercent as number).toFixed(1)).toBe('-18.7');
    expect(((await inverterTrailingComparison(ds.manager, await dtOrg(), String(devs[0].id), day, evalAt)).changePercent as number)).toBeGreaterThan(-12);
  });
  it('the same exactness on a fresh site with the fixture drop (fixed clock, both drop days, any cut-off)', async () => {
    const t = await signup();
    const s = await mkSite(t, inverters(3));
    await ds.query('UPDATE site_simulations SET drop_percent = 18.7 WHERE site_id = ?', [s.id]);
    await gen(t, s.id);
    for (const day of [TODAY(), YESTERDAY()]) expect((await affectedDrop(t, s, day)).toFixed(1)).toBe('-18.7');
  }, 60000);
  it('every DTSOLAR site has the drop scenario on one inverter (~ -18 %)', async () => {
    const sites = await rows();
    expect(sites).toHaveLength(11); // the 11 named sites; filler sites have no telemetry
    const org = await dtOrg();
    for (const s of sites) {
      expect(s.profile).toBe('output_drop');
      const devs = await ds.query("SELECT id FROM devices WHERE site_id = ? AND type = 'inverter' ORDER BY id", [s.id]);
      const day = addDays(localDateOf(new Date(s.a)), -1);
      const r = await inverterTrailingComparison(ds.manager, org, String(devs[Math.min(1, devs.length - 1)].id), day, new Date(localDayStart(addDays(day, 1)).getTime() + 1000));
      expect(r.status).toBe('ok');
      expect(r.changePercent).toBeLessThan(-17.5);
      expect(r.changePercent).toBeGreaterThan(-19);
    }
  }, 60000);
});

describe('POST /sites/:id/telemetry/simulate', () => {
  it('401 without token, 403 for a role without monitoring:simulate, 404 cross-tenant and malformed ids', async () => {
    await http.post(`/api/v1/sites/${siteA.id}/telemetry/simulate`).send({}).expect(401);
    const la1 = (await http.get('/api/v1/sites?q=long-an-1').set(bearer(dtAdmin)).expect(200)).body.items[0].id as string;
    await simulate(dtViewer, la1).expect(403);
    await simulate(B.token, siteA.id).expect(404);
    await simulate(A.token, 'abc').expect(404);
    await simulate(A.token, '999999999999').expect(404);
    await monitoring(B.token, siteA.id, '?range=day').expect(404);
    await monitoring(A.token, 'abc', '?range=day').expect(404);
  });
  it('validates the body (400)', async () => {
    for (const body of [{ profile: 'x' }, { anchorDate: 'abc' }, { anchorDate: '2026-02-30' }, { anchorDate: addDays(TODAY(), 1) }, { anchorDate: addDays(TODAY(), -40) }]) {
      await simulate(A.token, siteA.id, body).expect(400);
    }
  });
  it('re-arms synchronously within seconds, idempotently; profile/anchor change what the detector sees', async () => {
    const t0 = Date.now();
    const r = await simulate(A.token, siteA.id).expect(200);
    expect(Date.now() - t0).toBeLessThan(5000);
    expect(r.body).toMatchObject({ status: 'completed', simulated: true, profile: 'output_drop', anchorDate: TODAY(), siteId: siteA.id });
    expect(r.body.samples).toBeGreaterThan(0);
    const before = await counts(siteA.id);
    await simulate(A.token, siteA.id).expect(200);
    expect(await counts(siteA.id)).toEqual(before); // same params: same rows
    expect(await affectedDrop(A, siteA, TODAY())).toBeCloseTo(-18, 0);
    expect(await affectedDrop(A, siteA, YESTERDAY())).toBeCloseTo(-18, 0);
    await simulate(A.token, siteA.id, { profile: 'normal' }).expect(200);
    expect(Math.abs(await affectedDrop(A, siteA, TODAY()))).toBeLessThan(10);
    expect(Math.abs(await affectedDrop(A, siteA, YESTERDAY()))).toBeLessThan(10);
    const back = await simulate(A.token, siteA.id, { profile: 'output_drop', anchorDate: YESTERDAY() }).expect(200);
    expect(back.body).toMatchObject({ anchorDate: YESTERDAY() });
    expect(await affectedDrop(A, siteA, YESTERDAY())).toBeCloseTo(-18, 0);
    expect(await affectedDrop(A, siteA, addDays(YESTERDAY(), -1))).toBeCloseTo(-18, 0);
    expect(await affectedDrop(A, siteA, TODAY())).toBeGreaterThan(-10); // not a drop day (its baseline contains the dropped yesterday, so it reads slightly above 0)
    await simulate(A.token, siteA.id).expect(200); // re-arm for the later tests
  }, 60000);
  it('a second request within the cooldown is 429 (Vietnamese message); jobs of the same scenario coalesce under one deterministic id', async () => {
    const t = await signup();
    const s = await mkSite(t, inverters(1));
    await gen(t, s.id);
    await simulate(t.token, s.id).expect(200);
    const again = await simulateRaw(t.token, s.id).expect(429);
    expect(again.body).toMatchObject({ statusCode: 429, message: expect.stringMatching(/thử lại/) });
    const q = app.get(TelemetryQueue);
    const a = await q.enqueueRegenerate({ organizationId: t.org }, s.id, '2026-06-01', 'output_drop-2026-06-15-1');
    const b = await q.enqueueRegenerate({ organizationId: t.org }, s.id, '2026-06-01', 'output_drop-2026-06-15-1');
    expect(a).toBe(b);
    expect(a).toBe(`telemetry-regen-${s.id}-2026-06-01-output_drop-2026-06-15-1`);
  }, 60000);

  it('regenerates in per-chunk transactions (bounded rows per transaction)', async () => {
    const t = await signup();
    const s = await mkSite(t, inverters(2));
    const tx = jest.spyOn(ds, 'transaction');
    spies.push(tx as unknown as jest.SpyInstance);
    await gen(t, s.id);
    expect(tx.mock.calls.length).toBeGreaterThanOrEqual(Math.floor(365 / generatorModule.CHUNK_DAYS)); // ~53 chunks, never one transaction of the whole history
    expect(generatorModule.CHUNK_DAYS * 53 * 200).toBeLessThan(80_000); // even 200 devices stay far below the old ~300k-row array
  }, 60000);

  it('a worker job and a manual simulate in parallel serialize on the site lock: the final rows match the LATEST profile', async () => {
    const t = await signup();
    const s = await mkSite(t, [...inverters(3), { type: 'meter', vendor: 'growatt', serial: serial() }]);
    await gen(t, s.id); // output_drop, anchored today
    const fingerprint = async () => (await ds.query('SELECT COUNT(*) n, ROUND(SUM(power_kw), 3) p, ROUND(SUM(energy_total_kwh), 3) t FROM telemetry_samples WHERE site_id = ?', [s.id]))[0];
    for (const body of [{ profile: 'normal' }, { profile: 'output_drop', anchorDate: YESTERDAY() }]) {
      await Promise.all([processor.run(jobOf(t, s.id)), simulate(t.token, s.id, body).expect(200)]); // full-history job racing a re-arm
      const sim = (await ds.query('SELECT profile, anchor_date FROM site_simulations WHERE site_id = ?', [s.id]))[0];
      expect(sim.profile).toBe(body.profile);
      const raced = await fingerprint();
      await gen(t, s.id); // a clean full regeneration under the final profile
      expect(await fingerprint()).toEqual(raced); // nothing in the raced rows came from a stale profile
      if (body.profile === 'normal') expect(Math.abs(await affectedDrop(t, s, YESTERDAY()))).toBeLessThan(10);
      else expect(await affectedDrop(t, s, YESTERDAY())).toBeCloseTo(-18, 0);
    }
  }, 180000);

  it('a site soft-deleted before/while a job runs gets no rows after the delete', async () => {
    const t = await signup();
    const s = await mkSite(t, inverters(2));
    await gen(t, s.id);
    await http.delete(`/api/v1/sites/${s.id}`).set(bearer(t.token)).expect(204);
    const before = await counts(s.id);
    expect(await processor.run(jobOf(t, s.id))).toMatchObject({ skipped: expect.any(String) });
    expect(await generatorModule.generateSite(ds, t.org, s.id, { now: FIXED })).toBeNull();
    expect(await counts(s.id)).toEqual(before);
  }, 60000);

  it('a failure mid-generation leaves the site pending (detector unavailable, generating: true); refresh-all resumes it from pending_from', async () => {
    const t = await signup();
    const s = await mkSite(t, inverters(2));
    await gen(t, s.id);
    const orig = ds.transaction.bind(ds) as (...a: unknown[]) => Promise<unknown>;
    let n = 0;
    const tx = jest.spyOn(ds, 'transaction').mockImplementation(((...a: unknown[]) => (++n === 3 ? Promise.reject(new Error('crash mid-run')) : orig(...a))) as never);
    spies.push(tx as unknown as jest.SpyInstance);
    await simulate(t.token, s.id, { anchorDate: addDays(TODAY(), -10) }).expect(500); // tx 1 = scenario change, tx 2 = first chunk, tx 3 = crash
    tx.mockRestore();
    const sim = (await ds.query("SELECT generation_status st, DATE_FORMAT(pending_from, '%Y-%m-%d') pf, revision FROM site_simulations WHERE site_id = ?", [s.id]))[0];
    expect(sim).toMatchObject({ st: 'pending', pf: addDays(TODAY(), -11), revision: 1 });
    const inv = s.devices.map((d) => d.id).sort((a, b) => (BigInt(a) < BigInt(b) ? -1 : 1))[1];
    expect(await inverterTrailingComparison(ds.manager, t.org, inv, addDays(TODAY(), -10), FIXED)).toMatchObject({ status: 'unavailable', reason: 'regenerating', changePercent: null });
    expect((await monitoring(t.token, s.id, '?range=day').expect(200)).body.generating).toBe(true);
    const r = await processor.refreshAll(FIXED, [t.org]);
    expect(r.sites).toBeGreaterThanOrEqual(1);
    expect((await ds.query('SELECT generation_status st, pending_from pf FROM site_simulations WHERE site_id = ?', [s.id]))[0]).toMatchObject({ st: 'ready', pf: null });
    expect((await monitoring(t.token, s.id, '?range=day').expect(200)).body.generating).toBe(false);
    expect(await affectedDrop(t, s, addDays(TODAY(), -10))).toBeCloseTo(-18, 0); // fully regenerated for the new anchor
    expect(await affectedDrop(t, s, addDays(TODAY(), -11))).toBeCloseTo(-18, 0);
  }, 120000);

  it('the chunk cut-off is read under the lock per chunk, and an older clock never moves today\'s totals backwards', async () => {
    const t = await signup();
    const s = await mkSite(t, inverters(2));
    const late = new Date('2026-06-15T09:00:00Z'); // 16:00 local
    const early = new Date('2026-06-15T05:00:00Z'); // 12:00 local
    await generateSite(ds, t.org, s.id, { now: late });
    const snap = async () => ({
      day: Number((await ds.query('SELECT energy_kwh e FROM telemetry_daily WHERE site_id = ? AND day = ?', [s.id, '2026-06-15']))[0].e),
      dev: Number((await ds.query('SELECT SUM(energy_kwh) e FROM telemetry_device_daily WHERE site_id = ? AND day = ?', [s.id, '2026-06-15']))[0].e),
      n: Number((await ds.query('SELECT COUNT(*) n FROM telemetry_samples WHERE site_id = ? AND recorded_at >= ?', [s.id, '2026-06-14 17:00:00']))[0].n),
    });
    const before = await snap();
    await generateSite(ds, t.org, s.id, { now: early }); // an OLDER job finishing later
    expect(await snap()).toEqual(before);
    await generateSite(ds, t.org, s.id, { fromDate: '2026-06-14', clock: () => early });
    expect(await snap()).toEqual(before);
    let reads = 0;
    await generateSite(ds, t.org, s.id, { clock: () => { reads++; return late; } });
    expect(reads).toBeGreaterThanOrEqual(Math.floor(365 / generatorModule.CHUNK_DAYS)); // one read per chunk (plus the initial one)
    expect(await snap()).toEqual(before);
  }, 120000);

  it('re-arming when the old anchor is older than 30 days keeps counters and daily values coherent', async () => {
    const t = await signup();
    const s = await mkSite(t, inverters(2));
    const oldAnchor = addDays(TODAY(), -45);
    await ds.query('UPDATE site_simulations SET anchor_date = ? WHERE site_id = ?', [oldAnchor, s.id]);
    await gen(t, s.id, { fromDate: addDays(TODAY(), -60) }); // history written under the OLD scenario (45 days back)
    expect(await affectedDrop(t, s, oldAnchor)).toBeCloseTo(-18, 0);
    const r = await simulate(t.token, s.id, { anchorDate: TODAY() }).expect(200);
    expect(r.body.from).toBe(addDays(oldAnchor, -1)); // reaches back past the 30-day sample window
    expect(Math.abs(await affectedDrop(t, s, oldAnchor))).toBeLessThan(10); // the old drop is gone
    expect(await affectedDrop(t, s, TODAY())).toBeCloseTo(-18, 0);
    const inv = s.devices.map((d) => d.id).sort((a, b) => (BigInt(a) < BigInt(b) ? -1 : 1))[1];
    const rows: { i: string; t: string }[] = await ds.query('SELECT energy_interval_kwh i, energy_total_kwh t FROM telemetry_samples WHERE device_id = ? ORDER BY recorded_at', [inv]);
    expect(rows.length).toBeGreaterThan(55 * 53);
    for (let k = 1; k < rows.length; k++) expect(Number(rows[k].t) - Number(rows[k - 1].t)).toBeCloseTo(Number(rows[k].i), 2); // incl. the old boundary days
    const day = addDays(oldAnchor, 3);
    const daily = Number((await ds.query('SELECT energy_kwh e FROM telemetry_device_daily WHERE device_id = ? AND day = ?', [inv, day]))[0].e);
    const fromSamples = Number((await ds.query('SELECT SUM(energy_interval_kwh) e FROM telemetry_samples WHERE device_id = ? AND recorded_at >= ? AND recorded_at < ?', [inv, sqlDateTime(localDayStart(day)), sqlDateTime(localDayStart(addDays(day, 1)))]))[0].e);
    expect(daily).toBeCloseTo(fromSamples, 2);
  }, 120000);

  it('over the synchronous budget it answers 202 and enqueues a worker job for the same org', async () => {
    const big = await mkSite(A, inverters(20));
    expect(30 * 53 * 20).toBeGreaterThan(MAX_SYNC_ROWS);
    const r = await simulate(A.token, big.id, { anchorDate: addDays(TODAY(), -29) }).expect(202);
    expect(r.body).toMatchObject({ status: 'queued', simulated: true });
    const jobs = await queue.getJobs(['waiting', 'delayed', 'active', 'completed', 'failed'], 0, 200);
    const job = jobs.find((j) => j.data?.siteId === big.id && j.data?.fromDate);
    expect(job?.data).toMatchObject({ organizationId: A.org, fromDate: r.body.from });
  }, 60000);
});

describe('GET /sites/:id/monitoring', () => {
  it('401 without token; 400 on bad range/date', async () => {
    await http.get(`/api/v1/sites/${siteA.id}/monitoring?range=day`).expect(401);
    for (const q of ['', '?range=week', '?range=day&date=2026-02-30', '?range=day&date=abc', '?range=day&date=2026-02', '?range=day&date=2026', '?range=month&date=2026', '?range=month&date=2026-13', '?range=year&date=1999', '?range=year&date=20266']) {
      await monitoring(A.token, siteA.id, q).expect(400);
    }
  });
  it('day view: series, KPIs, weather, events, inverter table; simulated: true', async () => {
    const day = addDays(YESTERDAY(), -1); // a plain healthy day
    const b = (await monitoring(A.token, siteA.id, `?range=day&date=${day}`).expect(200)).body;
    expect(b).toMatchObject({ simulated: true, timezone: 'UTC+7', range: 'day', date: day, hasData: true, site: { id: siteA.id, capacityKwp: 300 } });
    expect(b.points).toHaveLength(53);
    expect(b.points[0].label).toBe('05:00');
    expect(b.points[52].label).toBe('18:00');
    expect(b.points[0].prPercent).toBeNull(); // dark edge: no NaN, null
    const noon = b.points.find((p: { label: string }) => p.label === '12:00');
    expect(noon.powerKw).toBeGreaterThan(100);
    expect(noon.prPercent).toBeGreaterThan(60);
    expect(noon.prPercent).toBeLessThan(110);
    expect(b.kpis.energyKwh).toBeGreaterThan(500);
    expect(b.kpis.prPercent).toBeGreaterThan(70);
    expect(b.kpis.prPercent).toBeLessThan(95);
    expect(b.kpis.currentPowerKw).toBeNull(); // past day
    expect(b.kpis.peakPowerKw).toBeGreaterThan(100);
    expect(b.kpis.inverterTempC).toBeGreaterThan(20);
    expect(b.weather).toMatchObject({ simulated: true });
    expect(b.weather.irradianceWm2).toBeGreaterThan(0);
    expect(b.events.some((e: { type: string }) => e.type === 'generation_start')).toBe(true);
    expect(b.inverters.map((i: { code: string }) => i.code)).toHaveLength(3);
    expect(Object.keys(b.inverters[0])).toEqual(expect.arrayContaining(['voltageV', 'currentA', 'temperatureC', 'status', 'powerKw']));
    expect(JSON.stringify(b)).not.toMatch(/NaN|Infinity/);
  });
  it('day view defaults to today (UTC+7) and works for today, a future day (empty) and an old day (empty)', async () => {
    const t = (await monitoring(A.token, siteA.id, '?range=day').expect(200)).body;
    expect(t.date).toBe(TODAY());
    expect(t.today).toBe(TODAY());
    const fut = (await monitoring(A.token, siteA.id, `?range=day&date=${addDays(TODAY(), 3)}`).expect(200)).body;
    expect(fut).toMatchObject({ hasData: false, points: [], weather: null });
    expect(fut.kpis.energyKwh).toBe(0);
    const old = (await monitoring(A.token, siteA.id, '?range=day&date=2020-01-01').expect(200)).body;
    expect(old.hasData).toBe(false);
    expect(old.kpis.prPercent).toBeNull();
  });
  it('month and year views come from the daily aggregates', async () => {
    const lastMonth = addDays(TODAY().slice(0, 7) + '-01', -1);
    const m = (await monitoring(A.token, siteA.id, `?range=month&date=${lastMonth.slice(0, 7)}`).expect(200)).body;
    expect(m).toMatchObject({ range: 'month', date: lastMonth.slice(0, 7), hasData: true });
    expect(m.points.length).toBeGreaterThanOrEqual(28);
    expect(m.points[0].label).toMatch(/^01\/\d{2}$/);
    expect(m.kpis.energyKwh).toBeCloseTo(m.points.reduce((t: number, p: { energyKwh: number }) => t + p.energyKwh, 0), 0);
    expect(m.kpis.prPercent).toBeGreaterThan(70);
    expect(m.kpis.energyChangePercent === null || Number.isFinite(m.kpis.energyChangePercent)).toBe(true);
    const y = (await monitoring(A.token, siteA.id, `?range=year&date=${TODAY().slice(0, 4)}`).expect(200)).body;
    expect(y.range).toBe('year');
    expect(y.points.length).toBe(6); // Jan..Jun of the fixed year (history starts 2025-06-16)
    expect(y.points[0].label).toMatch(/^\d{2}\/\d{4}$/);
    expect((await monitoring(A.token, siteA.id, '?range=month').expect(200)).body.date).toBe(TODAY().slice(0, 7));
  });

  it('today view (fixed clock 16:00 local): live power, weather and inverter values are present', async () => {
    const t = (await monitoring(A.token, siteA.id, '?range=day').expect(200)).body;
    expect(t.kpis.currentPowerKw).toBeGreaterThan(0);
    expect(t.weather).not.toBeNull();
    expect(t.points[t.points.length - 1].label).toBe('16:00');
    expect(t.inverters.every((i: { powerKw: number | null }) => i.powerKw !== null)).toBe(true);
  });
  it('month/year inverter energy comes from persisted per-inverter aggregates: never a false 0 for old periods; unknown = null', async () => {
    const sx = await mkSite(A, inverters(3));
    await gen(A, sx.id);
    const old = (await monitoring(A.token, sx.id, '?range=month&date=2026-03').expect(200)).body; // far outside the 30-day sample window
    expect(old.hasData).toBe(true);
    expect(old.inverters).toHaveLength(3);
    for (const i of old.inverters) expect(i.energyKwh).toBeGreaterThan(100);
    expect(old.inverters.reduce((t: number, i: { energyKwh: number }) => t + i.energyKwh, 0)).toBeCloseTo(old.kpis.energyKwh, 1); // inverters add up to the site
    const late = await http.post(`/api/v1/sites/${sx.id}/devices`).set(bearer(A.token)).send({ type: 'inverter', vendor: 'growatt', serial: serial(), ratedKw: 100 }).expect(201);
    const after = (await monitoring(A.token, sx.id, '?range=year&date=2026').expect(200)).body;
    expect(after.inverters.find((i: { deviceId: string }) => i.deviceId === late.body.id).energyKwh).toBeNull(); // no aggregate yet: unknown, not 0
  }, 90000);
  it('the year view never scans raw samples and uses a bounded number of queries', async () => {
    const sql: string[] = [];
    const params: string[][] = [];
    const orig = ds.manager.query.bind(ds.manager);
    const spy = jest.spyOn(ds.manager, 'query').mockImplementation(((q: string, p?: unknown[]) => { sql.push(q); params.push((p ?? []).filter((x): x is string => typeof x === 'string' && /^\d{4}-\d{2}-\d{2} /.test(x))); return orig(q, p); }) as never);
    spies.push(spy as unknown as jest.SpyInstance);
    await monitoring(A.token, siteA.id, '?range=year&date=2026').expect(200);
    expect(sql.length).toBeLessThanOrEqual(14);
    expect(sql.some((q) => /SUM\(\s*`?energy_interval_kwh/i.test(q) && !/INVERTER|`devices`/.test(q) && !q.includes('SELECT SUM(x.'))).toBe(false);
    // every statement that touches raw samples is time-bounded to at most ~1 day (latest-sample, today's events), never the history
    sql.forEach((q, i) => { if (q.includes('telemetry_samples')) { const ts = params[i].map((x) => Date.parse(`${x.replace(' ', 'T')}Z`)); expect(ts.length).toBeGreaterThanOrEqual(1); expect(Math.max(...ts) - Math.min(...ts)).toBeLessThanOrEqual(36 * 3_600_000); } });
  });
  it('adversarial decimals: the day total is summed in SQL as DECIMAL and rounded once (per-point rounding would give 0)', async () => {
    const t = await signup();
    const s = await mkSite(t, inverters(1));
    const dev = s.devices[0].id;
    for (let k = 0; k < 13; k++) await ds.query('INSERT INTO telemetry_samples (organization_id, site_id, device_id, recorded_at, power_kw, energy_interval_kwh, energy_total_kwh) VALUES (?, ?, ?, ?, 0.0016, 0.0004, 1)', [t.org, s.id, dev, `2025-05-05 ${String(1 + (k >> 2)).padStart(2, '0')}:${String((k % 4) * 15).padStart(2, '0')}:00`]);
    const b = (await monitoring(t.token, s.id, '?range=day&date=2025-05-05').expect(200)).body;
    expect(b.points.every((p: { energyKwh: number }) => p.energyKwh === 0)).toBe(true); // 0,0004 rounds to 0 per point (display only)
    expect(b.kpis.energyKwh).toBe(0.01); // exact 0,0052 kWh -> 0,01
  });
  it('the detector sees "unavailable", not a drop, when today has no samples', async () => {
    const t = await signup();
    const s = await mkSite(t, inverters(2));
    await gen(t, s.id);
    const inv = s.devices.map((d) => d.id).sort((a, b) => (BigInt(a) < BigInt(b) ? -1 : 1))[1];
    await ds.query('DELETE FROM telemetry_samples WHERE device_id = ? AND recorded_at >= ?', [inv, sqlDateTime(localDayStart(TODAY()))]);
    const r = await inverterTrailingComparison(ds.manager, t.org, inv, TODAY(), FIXED);
    expect(r).toMatchObject({ status: 'unavailable', reason: 'current_incomplete', changePercent: null });
  }, 60000);

  describe('UTC+7 edges and PR at zero irradiance (raw rows)', () => {
    const inv = () => siteA.devices.find((d) => d.type === 'inverter')!.id;
    const put = (at: string, kwh: number, kw: number) => ds.query('INSERT INTO telemetry_samples (organization_id, site_id, device_id, recorded_at, power_kw, energy_interval_kwh, energy_total_kwh) VALUES (?, ?, ?, ?, ?, ?, 1)', [A.org, siteA.id, inv(), at, kw, kwh]);
    const wx = (at: string, g: number) => ds.query('INSERT INTO site_weather_samples (organization_id, site_id, recorded_at, irradiance_wm2, ambient_temp_c, humidity_pct, wind_ms, cloud_pct) VALUES (?, ?, ?, ?, 25, 60, 1, 10)', [A.org, siteA.id, at, g]);
    it('16:59:00Z belongs to the local day, 17:00:00Z to the next one', async () => {
      await put('2025-03-10 16:59:00', 5, 20); await put('2025-03-10 17:00:00', 7, 28);
      const d10 = (await monitoring(A.token, siteA.id, '?range=day&date=2025-03-10').expect(200)).body;
      const d11 = (await monitoring(A.token, siteA.id, '?range=day&date=2025-03-11').expect(200)).body;
      expect(d10.kpis.energyKwh).toBe(5);
      expect(d10.points).toHaveLength(1);
      expect(d10.points[0].label).toBe('23:59');
      expect(d11.kpis.energyKwh).toBe(7);
      expect(d11.points[0].label).toBe('00:00');
    });
    it('month and year buckets switch at 17:00Z of the last day (daily rows are keyed by local date)', async () => {
      const row = (day: string, e: number) => ds.query('INSERT INTO telemetry_daily (organization_id, site_id, day, energy_kwh, peak_power_kw, irradiation_kwh_m2) VALUES (?, ?, ?, ?, 10, 1)', [A.org, siteA.id, day, e]);
      await row('2024-12-31', 50); await row('2025-01-01', 70); await row('2025-02-28', 100); await row('2025-03-01', 200);
      const kpi = async (q: string) => (await monitoring(A.token, siteA.id, q).expect(200)).body;
      expect((await kpi('?range=month&date=2025-02')).kpis.energyKwh).toBe(100);
      expect((await kpi('?range=month&date=2025-03')).kpis.energyKwh).toBe(200);
      expect((await kpi('?range=month&date=2025-01')).kpis.energyKwh).toBe(70);
      const y24 = await kpi('?range=year&date=2024');
      expect(y24.kpis.energyKwh).toBe(50);
      expect(y24.points).toHaveLength(1);
      const y25 = await kpi('?range=year&date=2025');
      expect(y25.points.find((p: { label: string }) => p.label === '01/2025').energyKwh).toBe(70);
      expect(y25.points.find((p: { label: string }) => p.label === '02/2025').energyKwh).toBe(100);
      expect(y25.points.find((p: { label: string }) => p.label === '03/2025').energyKwh).toBe(200);
    });
    it('PR is null (never NaN/Infinity) when the irradiance is zero', async () => {
      await put('2025-04-05 05:00:00', 10, 40); await wx('2025-04-05 05:00:00', 0);
      const b = (await monitoring(A.token, siteA.id, '?range=day&date=2025-04-05').expect(200)).body;
      expect(b.kpis.prPercent).toBeNull();
      expect(b.points[0].prPercent).toBeNull();
      expect(b.points[0].irradianceWm2).toBe(0);
      expect(b.kpis.energyKwh).toBe(10);
      expect(JSON.stringify(b)).not.toMatch(/NaN|Infinity/);
    });
  });
});

describe('GET /dashboard aggregates', () => {
  it('real 7-day production + PR from telemetry for the caller org only, extra fields additive', async () => {
    const d = (await http.get('/api/v1/dashboard').set(bearer(A.token)).expect(200)).body;
    expect(d).toMatchObject({ simulated: true, today: TODAY(), telemetry: { hasData: true } });
    expect(d.production).toHaveLength(7);
    expect(d.production[6].date).toBe(TODAY());
    for (const p of d.production) { expect(p.energyMwh).toBeGreaterThan(0); expect(p.prPercent).toBeGreaterThan(50); expect(p.prPercent).toBeLessThanOrEqual(100); }
    const own = Number((await ds.query('SELECT SUM(energy_kwh) e FROM telemetry_daily WHERE organization_id = ? AND day BETWEEN ? AND ?', [A.org, addDays(TODAY(), -6), TODAY()]))[0].e) / 1000;
    expect(d.totalEnergyMwh).toBeCloseTo(own, 2);
    expect(d.prAvgPercent).toBeGreaterThan(50);
    expect(d.totalEnergyPrevMwh).toBeGreaterThan(0);
    expect(d.kpis.plants).toBeGreaterThanOrEqual(1); // fixture sites are backdated below the frozen clock (see beforeAll)
    expect(d.aiSuggestion).toBeNull();
  });
  it('a fresh org gets an honest empty state; another org\'s telemetry never leaks in', async () => {
    const empty = (await http.get('/api/v1/dashboard').set(bearer(B.token)).expect(200)).body;
    expect(empty).toMatchObject({ simulated: false, production: [], totalEnergyMwh: 0, prAvgPercent: null, totalEnergyPrevMwh: null, aiSuggestion: null, telemetry: { hasData: false, lastSampleAt: null } });
  });
  it('DTSOLAR keeps its dashboard contract (kpis, plantStatus, AI hint with a decimal site id, alerts)', async () => {
    const d = (await http.get('/api/v1/dashboard').set(bearer(dtAdmin)).expect(200)).body;
    expect(d.simulated).toBe(true);
    expect(d.kpis).toMatchObject({ plants: 158, capacityMwp: 86.24 });
    expect(d.aiSuggestion.siteId).toMatch(/^\d+$/);
    expect(d.recentAlerts.length).toBeGreaterThan(0);
    expect(Array.isArray(d.production)).toBe(true);
  });
  it('adversarial decimals: window totals are summed in SQL and rounded once (per-day rounding would lose them)', async () => {
    const t = await signup();
    const s = await mkSite(t, inverters(1));
    for (let k = 0; k < 7; k++) await ds.query('INSERT INTO telemetry_daily (organization_id, site_id, day, energy_kwh, peak_power_kw, irradiation_kwh_m2) VALUES (?, ?, ?, 4.4, 1, 1)', [t.org, s.id, addDays(TODAY(), -k)]);
    const d = (await http.get('/api/v1/dashboard').set(bearer(t.token)).expect(200)).body;
    expect(d.production).toHaveLength(7);
    expect(d.production.every((p: { energyMwh: number }) => p.energyMwh === 0)).toBe(true); // 4,4 kWh = 0,0044 MWh per day
    expect(d.totalEnergyMwh).toBe(0.03); // exact 30,8 kWh = 0,0308 MWh (the per-day sum of rounded values would be 0)
  });
});

describe('permissions', () => {
  it('monitoring grants mirror ROLE_PERMISSIONS and the grant migration is idempotent', async () => {
    for (const role of [RoleCode.MANAGER, RoleCode.TECHNICIAN, RoleCode.VIEWER] as const) {
      expect(ROLE_PERMISSIONS[role].filter((p) => p.startsWith('monitoring:')).sort()).toEqual([...MONITORING_GRANTS[role]].sort());
    }
    expect(ROLE_PERMISSIONS[RoleCode.OWNER]).toEqual(expect.arrayContaining(MONITORING_GRANTS.OWNER));
    const qr = ds.createQueryRunner();
    try {
      const snap = async () => (await qr.query('SELECT id, permissions FROM roles ORDER BY id')) as unknown[];
      const before = JSON.stringify(await snap());
      await new MonitoringPermissions1796800050002().up(qr);
      await new MonitoringPermissions1796800050002().up(qr);
      expect(JSON.stringify(await snap())).toBe(before);
    } finally { await qr.release(); }
    const roles: { code: string; permissions: string | string[] }[] = await ds.query("SELECT r.code, r.permissions FROM roles r JOIN organizations o ON o.id = r.organization_id WHERE o.code = 'DTSOLAR'");
    const perms = (c: string): string[] => { const p = roles.find((r) => r.code === c)!.permissions; return typeof p === 'string' ? JSON.parse(p) : p; };
    expect(perms('VIEWER')).toContain('monitoring:read');
    expect(perms('VIEWER')).not.toContain('monitoring:simulate');
  });
});
