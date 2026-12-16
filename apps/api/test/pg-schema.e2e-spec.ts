import { DataSource } from 'typeorm';
import { buildDataSourceOptions } from '../src/database/data-source';

/** #304 sub-PR 4: what the PostgreSQL baseline migration must have created (needs a migrated database: npm run db:migrate). */
describe('PostgreSQL baseline schema', () => {
  let ds: DataSource;
  beforeAll(async () => { ds = await new DataSource(buildDataSourceOptions()).initialize(); });
  afterAll(async () => { await ds.destroy(); });

  it('creates the three telemetry hypertables on recorded_at with 7-day chunks', async () => {
    const rows: { hypertable_name: string }[] = await ds.query('SELECT hypertable_name FROM timescaledb_information.hypertables ORDER BY 1');
    expect(rows.map((r) => r.hypertable_name)).toEqual(['site_weather_samples', 'telemetry_samples', 'vendor_readings']);
    const dims: { column_name: string; ok: boolean }[] = await ds.query("SELECT column_name, time_interval = INTERVAL '7 days' AS ok FROM timescaledb_information.dimensions");
    expect(dims).toHaveLength(3);
    for (const d of dims) expect(d).toEqual({ column_name: 'recorded_at', ok: true });
  });

  it('installs timescaledb and unaccent', async () => {
    const rows: { extname: string }[] = await ds.query("SELECT extname FROM pg_extension WHERE extname IN ('timescaledb','unaccent') ORDER BY 1");
    expect(rows.map((r) => r.extname)).toEqual(['timescaledb', 'unaccent']);
  });

  it('f_unaccent is IMMUTABLE, PARALLEL SAFE and STRICT', async () => {
    const [f] = await ds.query("SELECT provolatile, proparallel, proisstrict FROM pg_proc WHERE proname = 'f_unaccent' AND pronamespace = 'public'::regnamespace");
    expect(f).toEqual({ provolatile: 'i', proparallel: 's', proisstrict: true });
    expect((await ds.query("SELECT public.f_unaccent('Đà Nẵng') AS v"))[0].v).toBe('Da Nang');
  });

  it('ci_ai ignores case and accents; vi_icu exists', async () => {
    const [r] = await ds.query("SELECT ('HÀ NỘI' = 'ha noi' COLLATE ci_ai) AS eq, (SELECT count(*)::int FROM pg_collation WHERE collname = 'vi_icu') AS vi");
    expect(r).toEqual({ eq: true, vi: 1 });
  });

  it('keeps telemetry keys composite (no surrogate id) and has the updated_at triggers', async () => {
    const cols: { table_name: string }[] = await ds.query("SELECT table_name FROM information_schema.columns WHERE table_schema = 'public' AND column_name = 'id' AND table_name IN ('telemetry_samples','vendor_readings','site_weather_samples')");
    expect(cols).toEqual([]);
  });

  it('has an updated_at trigger on exactly the tables that have an updated_at column', async () => {
    const withCol: { t: string }[] = await ds.query("SELECT table_name AS t FROM information_schema.columns WHERE table_schema = 'public' AND column_name = 'updated_at' ORDER BY 1");
    const withTrg: { t: string }[] = await ds.query("SELECT c.relname AS t FROM pg_trigger g JOIN pg_class c ON c.oid = g.tgrelid WHERE g.tgname LIKE 'trg\\_%\\_updated\\_at' AND NOT g.tgisinternal AND c.relnamespace = 'public'::regnamespace ORDER BY 1");
    expect(withTrg).toEqual(withCol);
    expect(withCol.length).toBeGreaterThan(0);
  });

  it('updated_at: a plain UPDATE bumps it, an explicit value wins (MySQL ON UPDATE parity)', async () => {
    const qr = ds.createQueryRunner();
    await qr.startTransaction();
    try {
      await qr.query("INSERT INTO organizations (code, name, created_at, updated_at) VALUES ('PGTRG', 'a', '2020-01-01T00:00:00Z', '2020-01-01T00:00:00Z')");
      const ts = async () => new Date((await qr.query("SELECT updated_at FROM organizations WHERE code = 'PGTRG'"))[0].updated_at).toISOString();
      await qr.query("UPDATE organizations SET name = 'b' WHERE code = 'PGTRG'");
      expect(new Date(await ts()).getUTCFullYear()).toBeGreaterThanOrEqual(2026);
      await qr.query("UPDATE organizations SET name = 'c', updated_at = '2021-02-03T04:05:06Z' WHERE code = 'PGTRG'");
      expect(await ts()).toBe('2021-02-03T04:05:06.000Z');
      // Known limit: SET updated_at = updated_at (MySQL: suppresses the bump) is indistinguishable from not naming the column, so it bumps.
    } finally { await qr.rollbackTransaction(); await qr.release(); }
  });

  it('updated_at: the transaction-local app.keep_updated_at opt-out keeps an unchanged value, otherwise it bumps', async () => {
    const qr = ds.createQueryRunner();
    await qr.startTransaction();
    try {
      await qr.query("INSERT INTO organizations (code, name, created_at, updated_at) VALUES ('PGKEEP', 'a', '2020-01-01T00:00:00Z', '2020-01-01T00:00:00Z')");
      const ts = async () => new Date((await qr.query("SELECT updated_at FROM organizations WHERE code = 'PGKEEP'"))[0].updated_at).toISOString();
      await qr.query("UPDATE organizations SET name = 'b', updated_at = '2020-01-01T00:00:00Z' WHERE code = 'PGKEEP'");
      expect(new Date(await ts()).getUTCFullYear()).toBeGreaterThanOrEqual(2026); // without the setting: bumps
      await qr.query("UPDATE organizations SET updated_at = '2020-01-01T00:00:00Z' WHERE code = 'PGKEEP'");
      await qr.query("SELECT set_config('app.keep_updated_at', 'on', true)");
      await qr.query("UPDATE organizations SET name = 'c', updated_at = '2020-01-01T00:00:00Z' WHERE code = 'PGKEEP'");
      expect(await ts()).toBe('2020-01-01T00:00:00.000Z'); // with it: kept
    } finally { await qr.rollbackTransaction(); await qr.release(); }
    const [{ v }] = await ds.query("SELECT coalesce(current_setting('app.keep_updated_at', true), '') AS v");
    expect(v).not.toBe('on'); // transaction-local: gone after the rollback
  });
});
