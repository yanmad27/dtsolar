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
    const [{ n }] = await ds.query("SELECT count(*)::int AS n FROM pg_trigger WHERE tgname LIKE 'trg\\_%\\_updated\\_at' AND NOT tgisinternal");
    expect(n).toBe(22);
  });
});
