import 'reflect-metadata';
import { Test } from '@nestjs/testing';
import { DataSource } from 'typeorm';
import { AppConfig } from '../src/config/config.module';
import { loadEnv, readEnv } from '../src/config/env';
import { Clock } from '../src/core/clock';
import { Organization } from '../src/database/entities/organization.entity';
import { TelemetryProcessor } from '../src/modules/telemetry/telemetry.processor';
import { purgeRawTelemetry, type RetentionConfig } from '../src/modules/telemetry/telemetry-retention';

loadEnv();
const DAY = 86_400_000;
const NOW = new Date('2026-06-15T09:00:00Z');
const at = (daysAgo: number, min = 0) => new Date(NOW.getTime() - daysAgo * DAY + min * 60_000);
const cfg = (over: Partial<RetentionConfig> = {}): RetentionConfig => ({ telemetryRetentionMode: 'delete', telemetryRawRetentionDays: 30, telemetryRetentionBatchSize: 1000, telemetryRetentionMaxBatches: 200, ...over });
const envMode = (e: Record<string, string>) => readEnv({ JWT_SECRET: 'x'.repeat(40), DB_NAME: 'd', DB_USER: 'u', DB_PASSWORD: 'p', ...e } as never).telemetryRetentionMode;

let ds: DataSource;
let clock: Clock;
let closeApp: () => Promise<void>;
let appCfg: AppConfig;
let orgA: string; let orgB: string; let orgFrozen: string;
const orgs: string[] = [];
let seq = 0;
const mkOrg = async (demoNow: Date | null) => {
  const code = `RT${Date.now().toString(36)}${++seq}`.toUpperCase();
  const o = await ds.getRepository(Organization).save({ code, name: code, demoNow });
  orgs.push(o.id);
  return o.id;
};
/** Distinct ids per org are enough: neither table has a foreign key to sites/devices. */
const sample = (org: string, dev: number, when: Date) => ds.query('INSERT INTO telemetry_samples (organization_id, site_id, device_id, recorded_at, power_kw, energy_interval_kwh, energy_total_kwh) VALUES ($1, $2, $3, $4, 1, 1, 1)', [org, org, `${org}${dev}`, when]);
const weather = (org: string, when: Date) => ds.query('INSERT INTO site_weather_samples (organization_id, site_id, recorded_at, irradiance_wm2, ambient_temp_c, humidity_pct, wind_ms, cloud_pct) VALUES ($1, $2, $3, 1, 1, 1, 1, 1)', [org, org, when]);
const count = async (table: string, org: string) => Number((await ds.query(`SELECT COUNT(*) AS n FROM ${table} WHERE organization_id = $1`, [org]))[0].n);
const seed = async (org: string, olds: number, news: number) => {
  for (let i = 0; i < olds; i++) { await sample(org, 1, at(31 + i, 0)); await weather(org, at(31 + i, 0)); }
  for (let i = 0; i < news; i++) { await sample(org, 1, at(i, 0)); await weather(org, at(i, 0)); }
};
const purge = (over: Partial<RetentionConfig> = {}) => purgeRawTelemetry(ds, clock, cfg(over), NOW, orgs);

beforeAll(async () => {
  const { AppModule } = await import('../src/app.module');
  const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
  ds = mod.get(DataSource);
  clock = mod.get(Clock);
  appCfg = mod.get(AppConfig);
  closeApp = () => mod.close();
  orgA = await mkOrg(null);
  orgB = await mkOrg(null);
  orgFrozen = await mkOrg(new Date('2025-01-20T05:45:00Z'));
});
afterAll(async () => {
  for (const id of orgs) {
    for (const t of ['telemetry_samples', 'site_weather_samples', 'telemetry_daily']) await ds.query(`DELETE FROM ${t} WHERE organization_id = $1`, [id]);
    await ds.getRepository(Organization).delete({ id });
  }
  await closeApp();
});
beforeEach(async () => {
  for (const id of orgs) for (const t of ['telemetry_samples', 'site_weather_samples', 'telemetry_daily']) await ds.query(`DELETE FROM ${t} WHERE organization_id = $1`, [id]);
});

describe('telemetry retention (#41)', () => {
  it('delete mode: removes rows older than the cutoff, keeps newer rows and daily aggregates', async () => {
    await seed(orgA, 4, 3);
    await ds.query("INSERT INTO telemetry_daily (organization_id, site_id, day, energy_kwh, peak_power_kw, irradiation_kwh_m2) VALUES ($1, $1, '2026-04-01', 10, 5, 4)", [orgA]);
    const r = await purge();
    expect(r).toMatchObject({ mode: 'delete', telemetrySamples: 4, siteWeatherSamples: 4, perOrg: { [orgA]: { telemetrySamples: 4, siteWeatherSamples: 4 } } });
    expect(await count('telemetry_samples', orgA)).toBe(3);
    expect(await count('site_weather_samples', orgA)).toBe(3);
    expect(await count('telemetry_daily', orgA)).toBe(1);
    expect((await ds.query('SELECT MIN(recorded_at) AS m FROM telemetry_samples WHERE organization_id = $1', [orgA]))[0].m.getTime()).toBeGreaterThan(NOW.getTime() - 30 * DAY);
  });

  it('is idempotent: a second run deletes nothing', async () => {
    await seed(orgA, 3, 2);
    await purge();
    const again = await purge();
    expect(again.telemetrySamples + again.siteWeatherSamples).toBe(0);
    expect(await count('telemetry_samples', orgA)).toBe(2);
  });

  it('judges every org by its own clock: a frozen demo-clock org keeps all its data, other real orgs are purged', async () => {
    await seed(orgA, 2, 1);
    await seed(orgB, 3, 1);
    await seed(orgFrozen, 5, 2); // all of it is "old" by the wall clock
    const r = await purge();
    expect(r.skippedFrozen).toBeGreaterThanOrEqual(1);
    expect(r.perOrg[orgFrozen]).toBeUndefined();
    expect(await count('telemetry_samples', orgFrozen)).toBe(7);
    expect(await count('site_weather_samples', orgFrozen)).toBe(7);
    expect(r.perOrg[orgA].telemetrySamples).toBe(2);
    expect(r.perOrg[orgB].telemetrySamples).toBe(3);
    expect(await count('telemetry_samples', orgA)).toBe(1);
    expect(await count('telemetry_samples', orgB)).toBe(1);
  });

  it('deletes in bounded batches: batch size 2 needs several batches; the per-run cap truncates and the next run continues', async () => {
    await seed(orgA, 7, 1);
    const calls: string[] = [];
    const orig = ds.query.bind(ds) as (...a: unknown[]) => Promise<unknown>;
    const spy = jest.spyOn(ds, 'query').mockImplementation(((...a: unknown[]) => {
      if (typeof a[0] === 'string' && a[0].startsWith('DELETE FROM telemetry_samples') && (a[1] as unknown[])[0] === orgA) calls.push('d');
      return orig(...a);
    }) as never);
    try {
      const capped = await purge({ telemetryRetentionBatchSize: 2, telemetryRetentionMaxBatches: 2 });
      expect(capped.truncatedOrgs).toBeGreaterThanOrEqual(1);
      expect(calls.length).toBe(2);
      expect(capped.perOrg[orgA].telemetrySamples).toBe(4);
      expect(await count('telemetry_samples', orgA)).toBe(4);
      calls.length = 0;
      const rest = await purge({ telemetryRetentionBatchSize: 2 });
      expect(calls.length).toBe(2); // 3 left → batch of 2, then batch of 1
      expect(rest.perOrg[orgA].telemetrySamples).toBe(3);
    } finally { spy.mockRestore(); }
    expect(await count('telemetry_samples', orgA)).toBe(1);
    expect(await count('site_weather_samples', orgA)).toBe(1);
  });

  it('config: default mode is dry-run; only the exact lowercase `delete` enables deletion; blank, garbage and wrong-case values (DELETE, Delete, OFF) fall back to dry-run', () => {
    expect(envMode({})).toBe('dry-run');
    expect(envMode({ TELEMETRY_RETENTION_MODE: '' })).toBe('dry-run');
    expect(envMode({ TELEMETRY_RETENTION_MODE: '   ' })).toBe('dry-run');
    for (const bad of ['true', '1', 'yes', 'deleet', 'drop', 'purge', 'delete now', 'dry_run', 'DELETE', 'Delete', 'OFF', 'Dry-Run']) expect(envMode({ TELEMETRY_RETENTION_MODE: bad })).toBe('dry-run');
    expect(envMode({ TELEMETRY_RETENTION_MODE: 'off' })).toBe('off');
    expect(envMode({ TELEMETRY_RETENTION_MODE: 'delete' })).toBe('delete');
    expect(envMode({ TELEMETRY_RETENTION_MODE: ' delete ' })).toBe('delete'); // surrounding whitespace is trimmed
    const ret = (v?: string) => readEnv({ JWT_SECRET: 'x'.repeat(40), DB_NAME: 'd', DB_USER: 'u', DB_PASSWORD: 'p', ...(v === undefined ? {} : { TELEMETRY_RAW_RETENTION_DAYS: v }) } as never).telemetryRawRetentionDays;
    expect([ret(), ret('0'), ret('x'), ret('3651'), ret('90')]).toEqual([30, 30, 30, 30, 90]);
  });

  describe('worker job', () => {
    // The handler calls purgeRawTelemetry without onlyOrgs (production never passes it). Wrap the shared module export so every
    // handler run is confined to this test's own orgs; delete mode can never touch rows of foreign orgs in a shared DB.
    const mod = jest.requireActual<{ purgeRawTelemetry: typeof purgeRawTelemetry }>('../src/modules/telemetry/telemetry-retention');
    afterEach(() => jest.restoreAllMocks());
    const run = async (mode: string) => {
      const real = mod.purgeRawTelemetry;
      const scopes: (string[] | undefined)[] = [];
      const purgeSpy = jest.spyOn(mod, 'purgeRawTelemetry').mockImplementation((d, c, cf, n) => { scopes.push(orgs); return real(d, c, cf, n, orgs); });
      const proc = new TelemetryProcessor({ ...appCfg, ...readEnv({ JWT_SECRET: 'x'.repeat(40), DB_NAME: 'd', DB_USER: 'u', DB_PASSWORD: 'p', TELEMETRY_RETENTION_MODE: mode } as never) } as AppConfig, ds, clock);
      const log = jest.spyOn((proc as unknown as { log: { log: (m: string) => void } }).log, 'log').mockImplementation(() => undefined);
      const handlers = (proc as unknown as { handlers: Record<string, (j: unknown) => Promise<unknown>> }).handlers;
      const res = (await handlers['telemetry.purge-raw']({ data: {} })) as Awaited<ReturnType<typeof purgeRawTelemetry>>;
      // The handler must actually have run the purge (once), and it ran confined to this test's orgs.
      expect(purgeSpy).toHaveBeenCalledTimes(1);
      expect(scopes).toEqual([orgs]);
      expect(orgs.length).toBeGreaterThanOrEqual(3);
      return { res, logged: log.mock.calls.map((c) => String(c[0])).join('\n') };
    };
    const ago = (d: number) => new Date(Date.now() - d * DAY);

    it('default mode (dry-run) deletes nothing and logs the would-delete counts per org', async () => {
      for (const d of [40, 35]) { await sample(orgA, 1, ago(d)); await weather(orgA, ago(d)); }
      await sample(orgA, 1, ago(1));
      const { res, logged } = await run('');
      expect(res).toMatchObject({ mode: 'dry-run' });
      expect(res.perOrg[orgA]).toEqual({ telemetrySamples: 2, siteWeatherSamples: 2 });
      expect(logged).toContain('DRY-RUN');
      expect(logged).toContain(`"${orgA}":{"telemetrySamples":2,"siteWeatherSamples":2}`);
      expect(await count('telemetry_samples', orgA)).toBe(3);
      expect(await count('site_weather_samples', orgA)).toBe(2);
    });

    it('a garbage mode value behaves as the default (nothing deleted)', async () => {
      await sample(orgA, 1, ago(40));
      const { res } = await run('DELETE!');
      expect(res.mode).toBe('dry-run');
      expect(await count('telemetry_samples', orgA)).toBe(1);
    });

    it('off mode computes and deletes nothing', async () => {
      await sample(orgA, 1, ago(40));
      const { res } = await run('off');
      expect(res).toMatchObject({ mode: 'off', orgs: 0, telemetrySamples: 0 });
      expect(await count('telemetry_samples', orgA)).toBe(1);
    });

    it('delete mode deletes (scoped to this test\'s orgs by the wrapper above)', async () => {
      await sample(orgA, 1, ago(40)); await weather(orgA, ago(40)); await sample(orgA, 1, ago(1));
      const { res, logged } = await run('delete');
      expect(res.mode).toBe('delete');
      expect(logged).toContain('DELETE');
      expect(await count('telemetry_samples', orgA)).toBe(1);
      expect(await count('site_weather_samples', orgA)).toBe(0);
    });
  });
});
