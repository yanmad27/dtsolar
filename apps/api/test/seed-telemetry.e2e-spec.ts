import 'reflect-metadata';
import { DataSource } from 'typeorm';
import { loadEnv } from '../src/config/env';
import { buildDataSourceOptions } from '../src/database/data-source';
import { runSeed } from '../src/database/seeds/seed';

loadEnv();
let ds: DataSource;
let org: string;
let la1: string;
const DEMO_NOW = '2025-01-20 05:45:00';
const rows = async (sql: string, p: unknown[] = []) => (await ds.query(sql, [org, ...p])) as Record<string, string>[];
const one = async (sql: string, p: unknown[] = []) => (await rows(sql, p))[0];
const day = (v: unknown) => (v instanceof Date ? v.toISOString() : String(v)).slice(0, 10);

/** Row checksums of everything F4c owns (updated_at included, so any touched row changes it). */
async function snapshot() {
  const t = async (table: string, cols: string) => (await one(`SELECT COUNT(*) n, COALESCE(SUM(hashtextextended(CONCAT_WS('|', ${cols}), 0)), 0) crc FROM ${table} WHERE organization_id = $1`)) as Record<string, string>;
  return {
    samples: await t('telemetry_samples', 'device_id, recorded_at, power_kw, energy_interval_kwh, energy_total_kwh, voltage_v, current_a, temperature_c'),
    weather: await t('site_weather_samples', 'site_id, recorded_at, irradiance_wm2, ambient_temp_c, humidity_pct, wind_ms, cloud_pct'),
    daily: await t('telemetry_daily', 'id, site_id, day, energy_kwh, peak_power_kw, irradiation_kwh_m2, updated_at'),
    deviceDaily: await t('telemetry_device_daily', 'id, device_id, day, energy_kwh, updated_at'),
    sims: await t('site_simulations', 'id, site_id, profile, anchor_date, drop_percent, generation_status, revision, updated_at'),
    summaries: await t('demo_screen_summaries', 'id, screen, metric_key, scope_key, range_key, value, updated_at'),
  };
}

beforeAll(async () => {
  ds = await new DataSource(buildDataSourceOptions()).initialize();
  await runSeed(ds);
  org = (await ds.query("SELECT id FROM organizations WHERE code = 'DTSOLAR'"))[0].id;
  la1 = (await one("SELECT id FROM sites WHERE organization_id = $1 AND slug = 'long-an-1'")).id;
});
afterAll(async () => { await ds.destroy(); });

describe('F4c seed: demo_screen_summaries S1-S10', () => {
  it('has exactly the 10 rows with the spec section 8 keys', async () => {
    const got = await rows('SELECT screen, metric_key, scope_key, range_key FROM demo_screen_summaries WHERE organization_id = $1 ORDER BY id');
    expect(got.map((r) => [r.screen, r.metric_key, r.scope_key === la1 ? 'LA1' : r.scope_key, r.range_key])).toEqual([
      ['dashboard', 'production.series', 'org', 'W7'],
      ['dashboard', 'siteStatus.labels', 'org', 'W7'],
      ['dashboard', 'kpi.openIncidents.previous', 'org', 'W7'],
      ['dashboard', 'ai.suggestion', 'org', 'W7'],
      ['customers', 'kpi.active.previous', 'org', 'W7'],
      ['monitoring', 'weather', 'LA1', 'D20'],
      ['monitoring', 'events.recent', 'LA1', 'D20'],
    ]);
    expect(await one('SELECT COUNT(*) n FROM demo_screen_summaries WHERE organization_id <> $1')).toMatchObject({ n: '0' });
  });

  it('stores the spec JSON literally', async () => {
    const val = async (screen: string, key: string) => JSON.parse(JSON.stringify((await one('SELECT value FROM demo_screen_summaries WHERE organization_id = $1 AND screen = $2 AND metric_key = $3', [screen, key])).value));
    expect(await val('dashboard', 'production.series')).toEqual({
      days: ['2025-01-14', '2025-01-15', '2025-01-16', '2025-01-17', '2025-01-18', '2025-01-19', '2025-01-20'],
      mwh: [52.1, 55.3, 56.7, 58.9, 60.1, 61.5, 61.2], prPct: [85.4, 86.8, 86.4, 88.0, 89.5, 89.8, 90.5], totalMwh: 405.8, previousTotalMwh: 382.1, deltaPct: 6.2,
    });
    expect(await val('dashboard', 'siteStatus.labels')).toEqual({ dang_hoat_dong: '82,3', giam_hieu_suat: '12,7', su_co: '5,0' });
    expect(await val('dashboard', 'kpi.openIncidents.previous')).toEqual({ previous: 11 });
    expect(await val('customers', 'kpi.active.previous')).toEqual({ previous: 107 });
    for (const k of ['site.header.capacityKwp', 'kpi.today', 'curve.day']) expect(await one('SELECT 1 x FROM demo_screen_summaries WHERE organization_id = $1 AND screen = $2 AND metric_key = $3', ['monitoring', k])).toBeUndefined(); // retired (#157)
    expect(await val('monitoring', 'weather')).toEqual({ tempC: 32, condition: 'Ít mây', humidityPct: 62, windMs: 3.2, windDir: 'ĐB', irradianceWm2: 728 });
    const ev = await val('monitoring', 'events.recent');
    expect(ev.map((e: { at: string; tone: string }) => [e.at, e.tone])).toEqual([['2025-01-20T05:36:00Z', 'ok'], ['2025-01-20T03:15:00Z', 'warn'], ['2025-01-20T01:57:00Z', 'info'], ['2025-01-19T22:32:00Z', 'ok']]);
    expect(ev[1].text).toBe('INV-02: 74 °C (ngưỡng cảnh báo 75 °C). Đang theo dõi.');
    expect((await val('dashboard', 'ai.suggestion')).recommendation).toBe('Kiểm tra, vệ sinh tấm pin và rà soát inverter (đặc biệt INV-02) trong 1–2 ngày tới.');
    // literals copied from docs/demo-fixture-spec.md section 8 (S4, S8, S10) and section 5
    const ai = await val('dashboard', 'ai.suggestion');
    expect(ai.siteName).toBe('NM ĐMT Long An 1');
    expect(ai.headline).toBe('Công trình NM ĐMT Long An 1 đang có dấu hiệu giảm hiệu suất.');
    expect(ai.body).toBe('Sản lượng 7 ngày gần nhất thấp hơn 18,7% so với mức trung bình của 4 tuần trước (61,8 MWh/ngày). Hiệu suất (PR) ở mức 78,4%, thấp hơn ngưỡng thông thường (~86–90%).');
    expect(ev.map((e: { title: string; text: string }) => [e.title, e.text])).toEqual([
      ['Hệ thống hoạt động ổn định', 'Công suất đạt 3,9 MWp, PR 78,4%.'],
      ['Nhiệt độ inverter cao', 'INV-02: 74 °C (ngưỡng cảnh báo 75 °C). Đang theo dõi.'],
      ['Kết nối lại thiết bị', 'INV-03 đã kết nối trở lại sau 2 phút mất kết nối.'],
      ['Bắt đầu phát điện', 'Hệ thống bắt đầu phát điện lúc 05:32, công suất 40 kW.'],
    ]);
  });
});

describe('retired summary cleanup (#157)', () => {
  it('a Long An 1 row of another range survives a reseed; only its own inserted row is removed', async () => {
    const ins = (r: string) => ds.query("INSERT INTO demo_screen_summaries (organization_id, screen, metric_key, scope_key, range_key, value) VALUES ($1, 'monitoring', 'kpi.today', $2, $3, '{}'::jsonb)", [org, la1, r]);
    await ins('D21');
    await ins('D20'); // a leftover retired row: the seed owns this exact key
    try {
      await runSeed(ds);
      expect(await one("SELECT 1 x FROM demo_screen_summaries WHERE organization_id = $1 AND scope_key = $2 AND metric_key = 'kpi.today' AND range_key = 'D21'", [la1])).toBeDefined();
      expect(await one("SELECT 1 x FROM demo_screen_summaries WHERE organization_id = $1 AND scope_key = $2 AND metric_key = 'kpi.today' AND range_key = 'D20'", [la1])).toBeUndefined();
    } finally {
      await ds.query("DELETE FROM demo_screen_summaries WHERE organization_id = $1 AND scope_key = $2 AND metric_key = 'kpi.today' AND range_key = 'D21'", [org, la1]);
    }
  });
});

describe('F4c seed: telemetry on the demo clock', () => {
  it('long-an-1 PR is 78,4 % on 20/01 and 77,1 % on 19/01 (derived from telemetry_daily)', async () => {
    const pr = async (d: string) => {
      const r = await one('SELECT d.energy_kwh e, d.irradiation_kwh_m2 h, s.capacity_kwp k FROM telemetry_daily d JOIN sites s ON s.id = d.site_id WHERE d.organization_id = $1 AND s.slug = $2 AND d.day = $3', ['long-an-1', d]);
      return (Number(r.e) / (Number(r.k) * Number(r.h))) * 100;
    };
    expect(Math.round((await pr('2025-01-20')) * 10) / 10).toBe(78.4);
    expect(Math.round((await pr('2025-01-19')) * 10) / 10).toBe(77.1);
    expect(Math.round(((await pr('2025-01-20')) - (await pr('2025-01-19'))) * 10) / 10).toBe(1.3);
  });

  it('INV-01..03 carry the exact samples at 2025-01-20T05:30Z and the 7-inverter mean temperature is 52,6 °C', async () => {
    const s = await rows("SELECT d.serial, t.voltage_v v, t.current_a a, t.temperature_c c FROM telemetry_samples t JOIN devices d ON d.id = t.device_id WHERE t.organization_id = $1 AND t.site_id = $2 AND t.recorded_at = '2025-01-20 05:30:00' AND d.type = 'inverter' ORDER BY d.serial", [la1]);
    expect(s.map((r) => r.serial)).toEqual([1, 2, 3, 4, 5, 6, 7].map((n) => `LONG-AN-1-INV-0${n}`));
    expect(s.slice(0, 3).map((r) => [Number(r.v), Number(r.a), Number(r.c)])).toEqual([[1103.4, 94.8, 51.9], [1101.9, 95.6, 74.0], [1104.7, 93.9, 52.3]]);
    expect(s.slice(3).map((r) => Number(r.c))).toEqual([47.0, 48.0, 47.5, 47.5]);
    const mean = s.reduce((t, r) => t + Number(r.c), 0) / s.length;
    expect(Math.round(mean * 10) / 10).toBe(52.6);
    expect((await rows("SELECT serial, status FROM devices WHERE organization_id = $1 AND serial IN ('LONG-AN-1-INV-01','LONG-AN-1-INV-02','LONG-AN-1-INV-03') ORDER BY serial")).map((r) => r.status)).toEqual(['online', 'warning', 'online']);
  });

  it('the donut counts are 130 / 20 / 8 of 158 sites', async () => {
    const r = await rows("SELECT status, COUNT(*) n FROM sites WHERE organization_id = $1 AND deleted_at IS NULL GROUP BY status");
    expect(Object.fromEntries(r.map((x) => [x.status, Number(x.n)]))).toMatchObject({ dang_hoat_dong: 130, giam_hieu_suat: 20, su_co: 8 });
  });

  it('DTSOLAR has all 7 production days of W7 (20/01 partial) and nothing is dated after demo_now', async () => {
    const days = (await rows("SELECT DISTINCT day FROM telemetry_daily WHERE organization_id = $1 AND day BETWEEN '2025-01-14' AND '2025-01-20' AND energy_kwh > 0 ORDER BY day")).map((r) => day(r.day));
    expect(days).toEqual(['2025-01-14', '2025-01-15', '2025-01-16', '2025-01-17', '2025-01-18', '2025-01-19', '2025-01-20']);
    expect(Number((await one('SELECT COUNT(*) n FROM telemetry_samples WHERE organization_id = $1 AND recorded_at > $2', [DEMO_NOW])).n)).toBe(0);
    expect(Number((await one("SELECT COUNT(*) n FROM telemetry_device_daily WHERE organization_id = $1 AND day > '2025-01-20'")).n)).toBe(0);
    expect(Number((await one('SELECT COUNT(*) n FROM site_weather_samples WHERE organization_id = $1 AND recorded_at > $2', [DEMO_NOW])).n)).toBe(0);
    expect(Number((await one("SELECT COUNT(*) n FROM telemetry_daily WHERE organization_id = $1 AND day > '2025-01-20'")).n)).toBe(0);
    expect(Number((await one('SELECT COUNT(*) n FROM telemetry_samples WHERE organization_id = $1 AND recorded_at = $2', [DEMO_NOW])).n)).toBeGreaterThan(0);
  });

  it('simulated telemetry exists for the 11 named sites only', async () => {
    expect(Number((await one('SELECT COUNT(DISTINCT site_id) n FROM telemetry_daily WHERE organization_id = $1')).n)).toBe(11);
  });
});

describe('F4c seed: idempotent and convergent', () => {
  it('a re-run changes no row (checksums incl. updated_at)', async () => {
    const before = await snapshot();
    await runSeed(ds);
    expect(await snapshot()).toEqual(before);
  });

  it('an old DB seeded on the real clock converges: rows after demo_now are purged, the anchor is reset, the figures hold', async () => {
    const clean = await snapshot();
    // simulate the pre-F4c state: a drop scenario anchored on a real date plus real-clock rows for a named site
    await ds.query("UPDATE site_simulations SET anchor_date = '2026-12-09' WHERE organization_id = $1 AND site_id = $2", [org, la1]);
    const inv = (await one("SELECT id FROM devices WHERE organization_id = $1 AND serial = 'LONG-AN-1-INV-01'")).id;
    await ds.query("INSERT INTO telemetry_samples (organization_id, site_id, device_id, recorded_at, power_kw, energy_interval_kwh, energy_total_kwh) VALUES ($1, $2, $3, '2026-12-09 05:00:00', 1, 1, 1)", [org, la1, inv]);
    await ds.query("INSERT INTO telemetry_daily (organization_id, site_id, day, energy_kwh, peak_power_kw, irradiation_kwh_m2) VALUES ($1, $2, '2026-12-09', 1, 1, 1)", [org, la1]);
    await ds.query("UPDATE telemetry_daily SET irradiation_kwh_m2 = 9 WHERE organization_id = $1 AND site_id = $2 AND day = '2025-01-20'", [org, la1]);
    await runSeed(ds);
    expect(Number((await one('SELECT COUNT(*) n FROM telemetry_samples WHERE organization_id = $1 AND recorded_at > $2', [DEMO_NOW])).n)).toBe(0);
    expect(Number((await one("SELECT COUNT(*) n FROM telemetry_daily WHERE organization_id = $1 AND day > '2025-01-20'")).n)).toBe(0);
    expect(day((await one('SELECT anchor_date a FROM site_simulations WHERE organization_id = $1 AND site_id = $2', [la1])).a)).toBe('2025-01-20');
    const r = await one("SELECT d.energy_kwh e, d.irradiation_kwh_m2 h FROM telemetry_daily d WHERE d.organization_id = $1 AND d.site_id = $2 AND d.day = '2025-01-20'", [la1]);
    expect(Math.round((Number(r.e) / (5200 * Number(r.h))) * 1000) / 10).toBe(78.4);
    expect(Number((await one("SELECT temperature_c t FROM telemetry_samples WHERE organization_id = $1 AND device_id = $2 AND recorded_at = '2025-01-20 05:30:00'", [inv])).t)).toBe(51.9);
    // counts are those of a clean seed again (daily/device-daily/weather/samples), and the next run is a no-op
    const after = await snapshot();
    expect([after.samples.n, after.weather.n, after.daily.n, after.deviceDaily.n]).toEqual([clean.samples.n, clean.weather.n, clean.daily.n, clean.deviceDaily.n]);
    await runSeed(ds);
    expect(await snapshot()).toEqual(after);
  });

  it('a partial history is rebuilt: INV-03 history and its 05:30Z sample deleted -> restored by a re-run', async () => {
    const clean = await snapshot();
    const inv3 = (await one("SELECT id FROM devices WHERE organization_id = $1 AND serial = 'LONG-AN-1-INV-03'")).id;
    await ds.query('DELETE FROM telemetry_samples WHERE device_id = $1 AND recorded_at < $2', [inv3, '2025-01-19 00:00:00']);
    await ds.query("DELETE FROM telemetry_samples WHERE device_id = $1 AND recorded_at = '2025-01-20 05:30:00'", [inv3]);
    await runSeed(ds);
    const r = (await ds.query("SELECT COUNT(*) n FROM telemetry_samples WHERE device_id = $1", [inv3]))[0];
    expect(Number(r.n)).toBe(19 * 53 + 32);
    expect(Number((await ds.query("SELECT temperature_c t FROM telemetry_samples WHERE device_id = $1 AND recorded_at = '2025-01-20 05:30:00'", [inv3]))[0].t)).toBe(52.3);
    expect((await snapshot()).samples.n).toBe(clean.samples.n);
  });

  it('a stray device-daily row after demo_now is purged on re-run', async () => {
    const inv = (await one("SELECT id FROM devices WHERE organization_id = $1 AND serial = 'LONG-AN-1-INV-01'")).id;
    await ds.query("INSERT INTO telemetry_device_daily (organization_id, site_id, device_id, day, energy_kwh) VALUES ($1, $2, $3, '2026-12-09', 1)", [org, la1, inv]);
    await runSeed(ds);
    expect(Number((await one("SELECT COUNT(*) n FROM telemetry_device_daily WHERE organization_id = $1 AND day > '2025-01-20'")).n)).toBe(0);
  });

  it('INV-02 device health converges to warning (drives "Cảnh báo nhẹ")', async () => {
    await ds.query("UPDATE devices SET status = 'online' WHERE organization_id = $1 AND serial = 'LONG-AN-1-INV-02'", [org]);
    await runSeed(ds);
    expect((await one("SELECT status FROM devices WHERE organization_id = $1 AND serial = 'LONG-AN-1-INV-02'")).status).toBe('warning');
  });
  it('device-daily completeness is per active inverter: a missing row is restored even when an obsolete device row pads the total', async () => {
    const inv = (await one("SELECT id FROM devices WHERE organization_id = $1 AND serial = 'LONG-AN-1-INV-04'")).id;
    const ghost = (await ds.query("INSERT INTO devices (organization_id, site_id, type, vendor, model, serial, status, deleted_at) VALUES ($1, $2, 'inverter', 'sungrow', 'old', 'LONG-AN-1-INV-99', 'offline', NOW()) RETURNING id", [org, la1]))[0].id;
    try {
      await ds.query("DELETE FROM telemetry_device_daily WHERE device_id = $1 AND day = '2025-01-10'", [inv]);
      await ds.query("INSERT INTO telemetry_device_daily (organization_id, site_id, device_id, day, energy_kwh) VALUES ($1, $2, $3, '2025-01-10', 1)", [org, la1, ghost]);
      await runSeed(ds);
      expect(Number((await ds.query("SELECT COUNT(*) n FROM telemetry_device_daily WHERE device_id = $1 AND day = '2025-01-10'", [inv]))[0].n)).toBe(1);
      expect(Number((await ds.query('SELECT COUNT(*) n FROM telemetry_device_daily WHERE device_id = $1', [inv]))[0].n)).toBe(20);
    } finally {
      await ds.query('DELETE FROM telemetry_device_daily WHERE device_id = $1', [ghost]);
      await ds.query('DELETE FROM devices WHERE id = $1', [ghost]);
    }
  });
});
