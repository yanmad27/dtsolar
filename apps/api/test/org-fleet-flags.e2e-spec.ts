import 'reflect-metadata';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import type { PostgresConnectionOptions } from 'typeorm/driver/postgres/PostgresConnectionOptions';
import { loadEnv } from '../src/config/env';
import { quoteId } from '../src/core/sql';
import { buildDataSourceOptions } from '../src/database/data-source';
import { runDemoReset, tenantTablesInDeleteOrder } from '../src/database/seeds/demo-reset';
import { runSeed } from '../src/database/seeds/seed';
import { DEMO_CAP_MESSAGE } from '../src/modules/integrations/demo-allowance';
import { bearer, loginToken } from './helpers';

loadEnv();
const STORAGE = mkdtempSync(join(tmpdir(), 'dt-fleet-'));
process.env.STORAGE_ROOT = STORAGE;
process.env.INTEGRATIONS_ENCRYPTION_KEY ||= 'a'.repeat(64);
const stamp = Date.now().toString(36);

describe('#411 real-connection cap (max_real_connections)', () => {
  let app: INestApplication; let ds: DataSource; let http: ReturnType<typeof request>;
  let token: string; let demo2Token: string;
  const made: { sites: string[]; customers: string[] } = { sites: [], customers: [] };
  const q = async (sql: string, p: unknown[] = []) => (await ds.query(sql, p)) as Record<string, string>[];
  const native = (siteId: string) => ({ siteId, vendor: 'solax', mode: 'native', externalPlantId: '12345', config: { region: 'eu' }, credentials: { clientId: 'cid-test', clientSecret: 'secret-test' } });
  const mkCustomer = async (t: string) => { const id = (await http.post('/api/v1/customers').set(bearer(t)).send({ name: `Khách Fleet ${stamp}` }).expect(201)).body.id as string; made.customers.push(id); return id; };
  const mkSite = async (t: string, customerId: string, name: string) => { const id = (await http.post('/api/v1/sites').set(bearer(t)).send({ customerId, name, capacityKwp: 50, connectorVendor: 'growatt', simulationProfile: 'output_drop' }).expect(201)).body.id as string; made.sites.push(id); return id; };
  const setOrg = (code: string, allow: boolean, max: number) => ds.query('UPDATE organizations SET allow_real_connections = $1, max_real_connections = $2 WHERE code = $3', [allow, max, code]);

  beforeAll(async () => {
    const { AppModule } = await import('../src/app.module');
    const { setupApp } = await import('../src/app.setup');
    const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = mod.createNestApplication();
    setupApp(app);
    await app.init();
    await app.listen(0, '127.0.0.1');
    ds = app.get(DataSource);
    http = request(app.getHttpServer());
    await runSeed(ds);
    token = await loginToken(app, 'DTSOLAR', 'admin@dtsolar.vn');
    demo2Token = await loginToken(app, 'DEMO2', 'admin@demo2.vn');
  });

  afterAll(async () => {
    await setOrg('DTSOLAR', true, 1);
    await setOrg('DEMO2', false, 1);
    for (const t of await tenantTablesInDeleteOrder(ds)) {
      for (const col of ['site_id', 'customer_id']) await ds.query(`DELETE FROM ${quoteId(t)} WHERE ${quoteId(col)} = ANY($1::bigint[])`, [[...made.sites, ...made.customers]]).catch(() => undefined);
    }
    for (const t of ['sites', 'customers']) await ds.query(`DELETE FROM ${quoteId(t)} WHERE id = ANY($1::bigint[])`, [[...made.sites, ...made.customers]]).catch(() => undefined);
    await app.close();
  });

  /** DEMO2 starts every test from zero connections at the given cap, so no test depends on another's state. */
  const freshDemo2 = async (cap: number, sites: number) => {
    await ds.query("DELETE FROM vendor_connections WHERE organization_id = (SELECT id FROM organizations WHERE code = 'DEMO2')");
    await setOrg('DEMO2', true, cap);
    const c = await mkCustomer(demo2Token);
    const ids: string[] = [];
    for (let i = 0; i < sites; i++) ids.push(await mkSite(demo2Token, c, `Own ${cap}-${i} ${stamp}-${Math.random().toString(36).slice(2, 6)}`));
    return ids;
  };

  it('a fresh seed leaves DTSOLAR at cap 1 / full and DEMO2 at cap 1 / full (the seed never sets the fleet flags)', async () => {
    const rows = await q("SELECT code, max_real_connections m, demo_profile p FROM organizations WHERE code IN ('DTSOLAR', 'DEMO2') ORDER BY code");
    expect(rows.map((r) => `${r.code}:${r.m}:${r.p}`)).toEqual(['DEMO2:1:full', 'DTSOLAR:1:full']);
  });

  it('a flagged demo org with the default cap still refuses the 2nd connection', async () => {
    await setOrg('DTSOLAR', true, 1);
    const c = await mkCustomer(token); const a = await mkSite(token, c, `Cap1 A ${stamp}`); const b = await mkSite(token, c, `Cap1 B ${stamp}`);
    await http.post('/api/v1/integrations').set(bearer(token)).send(native(a)).expect(201);
    expect((await http.post('/api/v1/integrations').set(bearer(token)).send(native(b)).expect(409)).body.message).toBe(DEMO_CAP_MESSAGE);
  });

  it('a flagged demo org with cap 8 accepts connections 2..8 under the lock and refuses the 9th', async () => {
    const ids = await freshDemo2(8, 9);
    for (const id of ids.slice(0, 8)) await http.post('/api/v1/integrations').set(bearer(demo2Token)).send(native(id)).expect(201);
    const r = await http.post('/api/v1/integrations').set(bearer(demo2Token)).send(native(ids[8])).expect(409);
    expect(r.body.message).toBe(DEMO_CAP_MESSAGE);
    expect((await q("SELECT COUNT(*) n FROM vendor_connections vc JOIN organizations o ON o.id = vc.organization_id WHERE o.code = 'DEMO2' AND vc.site_id = ANY($1::bigint[])", [ids]))[0].n).toBe('8');
    expect((await q('SELECT telemetry_source t FROM sites WHERE id = $1', [ids[8]]))[0].t).toBe('simulated');
  });

  it('a soft-deleted connection does not count toward the cap', async () => {
    const [a, b, c] = await freshDemo2(2, 3);
    await http.post('/api/v1/integrations').set(bearer(demo2Token)).send(native(a)).expect(201);
    await http.post('/api/v1/integrations').set(bearer(demo2Token)).send(native(b)).expect(201);
    expect((await http.post('/api/v1/integrations').set(bearer(demo2Token)).send(native(c)).expect(409)).body.message).toBe(DEMO_CAP_MESSAGE);
    await ds.query('UPDATE vendor_connections SET deleted_at = now() WHERE site_id = $1', [a]);
    await http.post('/api/v1/integrations').set(bearer(demo2Token)).send(native(c)).expect(201); // 1 live + 1 = cap
    expect((await http.post('/api/v1/integrations').set(bearer(demo2Token)).send(native(a)).expect(409)).body.message).toBe(DEMO_CAP_MESSAGE);
  });

  it('two parallel POSTs at count = cap - 1 give exactly one success', async () => {
    const [a, b, c] = await freshDemo2(2, 3);
    await http.post('/api/v1/integrations').set(bearer(demo2Token)).send(native(a)).expect(201);
    const res = await Promise.all([b, c].map((id) => http.post('/api/v1/integrations').set(bearer(demo2Token)).send(native(id))));
    expect(res.map((r) => r.status).sort()).toEqual([201, 409]);
    expect((await q("SELECT COUNT(*) n FROM vendor_connections WHERE deleted_at IS NULL AND site_id = ANY($1::bigint[])", [[a, b, c]]))[0].n).toBe('2');
  });

  it('a non-demo org is unaffected by the cap (several connections)', async () => {
    const su = await http.post('/api/v1/auth/signup').send({ organizationName: 'Thử Fleet', organizationCode: `FL${stamp}`.toUpperCase(), fullName: 'Chủ', email: 'o@fleet.vn', password: 'matkhau123' }).expect(201);
    const t = su.body.accessToken as string;
    const c = await mkCustomer(t);
    for (let i = 0; i < 3; i++) {
      const s = await mkSite(t, c, `Free ${i}`);
      await http.post('/api/v1/integrations').set(bearer(t)).send({ siteId: s, vendor: 'solax', mode: 'bridge', externalPlantId: '12345', config: {}, credentials: {} }).expect(201);
    }
  });
});

describe('#411 demo_profile = minimal (scratch database)', () => {
  const base = buildDataSourceOptions() as PostgresConnectionOptions;
  const name = `dtsolar_fleet_min_${process.pid}`;
  let root: DataSource; let ds: DataSource;
  const one = async (sql: string, p: unknown[] = []) => ((await ds.query(sql, p)) as Record<string, string>[])[0];
  const org = async () => (await one("SELECT id FROM organizations WHERE code = 'DTSOLAR'")).id;
  const sets = async () => {
    const o = await org();
    const col = async (sql: string) => ((await ds.query(sql, [o])) as { v: string }[]).map((r) => r.v).sort();
    return {
      customers: await col('SELECT code v FROM customers WHERE organization_id = $1 AND deleted_at IS NULL'),
      sites: await col('SELECT slug v FROM sites WHERE organization_id = $1 AND deleted_at IS NULL'),
      alerts: await col('SELECT fixture_key v FROM alerts WHERE organization_id = $1 AND deleted_at IS NULL'),
      analyses: await col('SELECT a.fixture_key v FROM alert_analyses x JOIN alerts a ON a.id = x.alert_id WHERE x.organization_id = $1'),
      tickets: await col('SELECT code v FROM tickets WHERE organization_id = $1 AND deleted_at IS NULL'),
      ticketSites: await col('SELECT DISTINCT s.slug v FROM tickets t JOIN sites s ON s.id = t.site_id WHERE t.organization_id = $1'),
      devices: await col('SELECT serial v FROM devices WHERE organization_id = $1 AND deleted_at IS NULL'),
      stageSites: await col('SELECT DISTINCT s.slug v FROM site_stage_history h JOIN sites s ON s.id = h.site_id WHERE h.organization_id = $1'),
      summaries: await col('SELECT DISTINCT screen v FROM demo_screen_summaries WHERE organization_id = $1'),
      summaryRows: await col("SELECT screen || '/' || metric_key || '@' || scope_key v FROM demo_screen_summaries WHERE organization_id = $1"),
      survey: await col('SELECT item_key v FROM impact_survey_items WHERE organization_id = $1'),
      users: await col('SELECT email v FROM users WHERE organization_id = $1'),
      technicians: await col("SELECT u.email v FROM users u JOIN roles r ON r.id = u.role_id WHERE u.organization_id = $1 AND r.code = 'TECHNICIAN'"),
      telemetrySites: await col('SELECT DISTINCT s.slug v FROM telemetry_daily d JOIN sites s ON s.id = d.site_id WHERE d.organization_id = $1'),
    };
  };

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

  it('a fresh seed is the full set at cap 1 / full', async () => {
    await runSeed(ds);
    const full = await sets();
    expect(full.sites.length).toBe(158);
    expect(full.customers.length).toBe(126);
    expect(full.tickets.length).toBe(94);
    expect(full.summaryRows.length).toBe(7); // S1-S5, S9, S10
    expect((await one("SELECT max_real_connections m, demo_profile p FROM organizations WHERE code = 'DTSOLAR'"))).toEqual({ m: 1, p: 'full' });
  }, 300000);

  it('production path: a full seed, then flipping to minimal and seeding again, throws nothing and leaves every existing row untouched', async () => {
    const snap = async () => {
      const out: Record<string, string> = {};
      for (const t of ['customers', 'sites', 'devices', 'alerts', 'tickets', 'ticket_events', 'telemetry_samples', 'alert_seen_states', 'demo_screen_summaries', 'alert_analyses', 'site_stage_history']) {
        const r = await one(`SELECT COUNT(*) n, md5(COALESCE(string_agg(x::text, '|' ORDER BY x::text), '')) h FROM "${t}" x`); // whole-row checksum: updated_at included
        out[t] = JSON.stringify(r);
      }
      return out;
    };
    const before = await snap();
    await ds.query("UPDATE organizations SET demo_profile = 'minimal' WHERE code = 'DTSOLAR'");
    await expect(runSeed(ds)).resolves.toBeUndefined();
    expect(await snap()).toEqual(before);
    expect((await one("SELECT max_real_connections m FROM organizations WHERE code = 'DTSOLAR'")).m).toBe(1);
  }, 300000);

  it('minimal: seed (twice) yields exactly the long-an-1 set; reset + seed yields the same set and keeps vendor sites', async () => {
    // Wipe the full seed through a demo reset (users are re-created by the next seed), then flip the flags exactly as the migration does for production.
    await runDemoReset(ds, { token: 'wipe-full', storageRoot: STORAGE, reseed: async () => undefined, log: () => undefined });
    await ds.query("UPDATE organizations SET demo_profile = 'minimal' WHERE code = 'DTSOLAR'");
    await runSeed(ds);
    const first = await sets();
    expect(first.customers).toEqual(['KH-0009']);
    expect(first.sites).toEqual(['long-an-1']);
    expect(first.alerts).toEqual(['alert-fx-05', 'alert-fx-07', 'alert-fx-09', 'alert-la1-output-drop']);
    expect(first.analyses.every((k) => first.alerts.includes(k))).toBe(true);
    expect(first.analyses).toContain('alert-la1-output-drop');
    expect(first.tickets.length).toBeGreaterThan(0);
    expect(first.ticketSites).toEqual(['long-an-1']);
    expect(first.devices).toEqual(expect.arrayContaining(['LONG-AN-1-DL-01', 'LONG-AN-1-INV-02']));
    expect(first.devices.every((s) => s.startsWith('LONG-AN-1-'))).toBe(true);
    expect(first.telemetrySites).toEqual(['long-an-1']);
    expect(first.stageSites).toEqual(['long-an-1']); // no pre-operation site
    expect(first.summaries.length).toBeGreaterThan(0);
    const laId = (await one("SELECT id FROM sites WHERE slug = 'long-an-1' AND organization_id = $1", [await org()])).id;
    expect(first.summaryRows).toEqual([`dashboard/ai.suggestion@org`, `monitoring/events.recent@${laId}`, `monitoring/weather@${laId}`].sort()); // no mock-fleet org rows (S1/S2/S3/S5)
    expect(first.survey.length).toBe(5);
    expect(first.users).toEqual(expect.arrayContaining(['admin@dtsolar.vn', 'manager@dtsolar.vn', 'tech@dtsolar.vn', 'viewer@dtsolar.vn'])); // every public demo login survives
    expect(first.technicians.length).toBeGreaterThan(0);
    expect(Number((await one("SELECT COUNT(*) n FROM organizations WHERE code = 'DTSOLAR' AND demo_now IS NOT NULL")).n)).toBe(1);
    await runSeed(ds); // idempotent
    expect(await sets()).toEqual(first);
    expect((await one("SELECT max_real_connections m, demo_profile p FROM organizations WHERE code = 'DTSOLAR'"))).toEqual({ m: 1, p: 'minimal' }); // the seed never touches the flags

    // A real (vendor-mode) site with its customer, device, connection, stage history and activity.
    const o = await org();
    const cust = (await one("INSERT INTO customers (organization_id, code, name) VALUES ($1, 'KH-REAL', 'Khách thật') RETURNING id", [o])).id;
    const site = (await one("INSERT INTO sites (organization_id, customer_id, name, slug, telemetry_source) VALUES ($1, $2, 'Trạm thật', 'tram-that', 'vendor') RETURNING id", [o, cust])).id;
    await ds.query("INSERT INTO devices (organization_id, site_id, type, vendor, serial) VALUES ($1, $2, 'inverter', 'solax', 'REAL-INV-1')", [o, site]);
    await ds.query("INSERT INTO vendor_connections (organization_id, site_id, vendor, mode, external_plant_id, config) VALUES ($1, $2, 'solax', 'native', '12345', '{}'::jsonb)", [o, site]);
    await ds.query("INSERT INTO site_stage_history (organization_id, site_id, to_stage, entered_at, source) VALUES ($1, $2, 'van_hanh', now(), 'user')", [o, site]);
    await ds.query("INSERT INTO customer_activities (organization_id, customer_id, site_id, type, occurred_at, source) VALUES ($1, $2, $3, 'ghi_chu', now(), 'user')", [o, cust, site]);
    // A mock row that someone created by hand and a later reset must wipe.
    const junk = (await one("INSERT INTO customers (organization_id, code, name) VALUES ($1, 'KH-JUNK', 'Rác') RETURNING id", [o])).id;
    await ds.query("INSERT INTO sites (organization_id, customer_id, name, slug) VALUES ($1, $2, 'Rác', 'rac')", [o, junk]);

    await ds.query("INSERT INTO customer_activities (organization_id, customer_id, site_id, type, occurred_at, source) VALUES ($1, $2, (SELECT id FROM sites WHERE slug = 'rac'), 'ghi_chu', now(), 'user')", [o, cust]);
    const res = await runDemoReset(ds, { token: 'reset-minimal', storageRoot: STORAGE, reseed: runSeed, log: () => undefined });
    expect(res.status).toBe('reset');
    const after = await sets();
    expect(after.customers).toEqual(['KH-0009', 'KH-REAL']);
    expect(after.sites).toEqual(['long-an-1', 'tram-that']);
    expect({ ...after, customers: first.customers, sites: first.sites, devices: first.devices, stageSites: first.stageSites, summaryRows: first.summaryRows }).toEqual({ ...first, users: after.users, technicians: after.technicians });
    expect(after.summaryRows.map((r) => r.replace(/@\d+$/, '@site'))).toEqual(first.summaryRows.map((r) => r.replace(/@\d+$/, '@site'))); // the site id changed with the reseed
    expect(after.devices).toContain('REAL-INV-1');
    expect((await one("SELECT COUNT(*) n FROM vendor_connections WHERE site_id = (SELECT id FROM sites WHERE slug = 'tram-that')")).n).toBe('1');
    expect((await one("SELECT COUNT(*) n FROM site_stage_history h JOIN sites s ON s.id = h.site_id WHERE s.slug = 'tram-that'")).n).toBe('1'); // preserved lifecycle record
    expect((await one("SELECT COUNT(*) n FROM customer_activities a JOIN customers c ON c.id = a.customer_id WHERE c.code = 'KH-REAL'")).n).toBe('2'); // both kept
    expect((await one("SELECT COUNT(*) n FROM customer_activities a JOIN customers c ON c.id = a.customer_id WHERE c.code = 'KH-REAL' AND a.site_id IS NULL")).n).toBe('1'); // the one that pointed at a wiped site is detached
    expect((await one("SELECT demo_profile p FROM organizations WHERE code = 'DTSOLAR'")).p).toBe('minimal');
  }, 300000);
});
