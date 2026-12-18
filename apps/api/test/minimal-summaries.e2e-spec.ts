import 'reflect-metadata';
import { DataSource } from 'typeorm';
import type { PostgresConnectionOptions } from 'typeorm/driver/postgres/PostgresConnectionOptions';
import { loadEnv } from '../src/config/env';
import { quoteId } from '../src/core/sql';
import { buildDataSourceOptions } from '../src/database/data-source';
import { runSeed } from '../src/database/seeds/seed';

loadEnv();

/** #414: the minimal demo profile never creates the mock-fleet org summaries (S1/S2/S3/S5); the full profile keeps all 7 rows. Scratch database. */
describe('#414 demo_screen_summaries by demo_profile (scratch database)', () => {
  const base = buildDataSourceOptions() as PostgresConnectionOptions;
  const name = `dtsolar_min_sum_${process.pid}`;
  let root: DataSource; let ds: DataSource;
  const rows = async () => ((await ds.query("SELECT s.screen || '/' || s.metric_key || '@' || CASE WHEN s.scope_key = 'org' THEN 'org' ELSE 'site' END v FROM demo_screen_summaries s JOIN organizations o ON o.id = s.organization_id WHERE o.code = 'DTSOLAR'")) as { v: string }[]).map((r) => r.v).sort();

  beforeAll(async () => {
    root = await new DataSource({ type: 'postgres', host: base.host, port: base.port, username: base.username, password: base.password, database: 'postgres', ssl: base.ssl }).initialize();
    await root.query(`CREATE DATABASE ${quoteId(name)}`);
    ds = await new DataSource({ ...base, database: name }).initialize();
    await ds.runMigrations();
  }, 120000);

  afterAll(async () => {
    await ds?.destroy();
    await root?.query(`DROP DATABASE IF EXISTS ${quoteId(name)} WITH (FORCE)`);
    await root?.destroy();
  });

  it('full: all 7 rows; flipping to minimal and re-seeding deletes nothing', async () => {
    await runSeed(ds);
    const full = await rows();
    expect(full).toEqual(['customers/kpi.active.previous@org', 'dashboard/ai.suggestion@org', 'dashboard/kpi.openIncidents.previous@org', 'dashboard/production.series@org', 'dashboard/siteStatus.labels@org', 'monitoring/events.recent@site', 'monitoring/weather@site']);
    await ds.query("UPDATE organizations SET demo_profile = 'minimal' WHERE code = 'DTSOLAR'");
    await runSeed(ds);
    expect(await rows()).toEqual(full); // the seed stops creating, never deletes
  }, 300000);

  it('minimal on an empty summary table: only ai.suggestion and the long-an-1 site rows', async () => {
    await ds.query("DELETE FROM demo_screen_summaries WHERE organization_id = (SELECT id FROM organizations WHERE code = 'DTSOLAR')");
    await runSeed(ds);
    expect(await rows()).toEqual(['dashboard/ai.suggestion@org', 'monitoring/events.recent@site', 'monitoring/weather@site']);
    await runSeed(ds); // idempotent
    expect(await rows()).toHaveLength(3);
  }, 300000);
});
