import 'reflect-metadata';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import type { MysqlConnectionOptions } from 'typeorm/driver/mysql/MysqlConnectionOptions';
import { loadEnv, readEnv } from '../src/config/env';
import { buildDataSourceOptions } from '../src/database/data-source';
import { FIXTURE_ALERT_KEY } from '../src/database/seeds/dtsolar-alerts';
import { DemoResetError, hashToken, runDemoReset, tenantTablesInDeleteOrder } from '../src/database/seeds/demo-reset';
import { runSeed } from '../src/database/seeds/seed';
import { bearer } from './helpers';

loadEnv();
const STORAGE = mkdtempSync(join(tmpdir(), 'dt-demo-reset-'));
process.env.STORAGE_ROOT = STORAGE;

let app: INestApplication;
let ds: DataSource;
let http: ReturnType<typeof request>;
const stamp = Date.now().toString(36);
const TOKENS: string[] = [];
const tok = (n: string) => { const t = `jest-${stamp}-${n}`; TOKENS.push(hashToken(t)); return t; };
const lines: string[] = [];
const run = (token: string | undefined) => runDemoReset(ds, { token, storageRoot: STORAGE, reseed: runSeed, log: (l) => lines.push(l) });
const q = async (sql: string, p: unknown[] = []) => (await ds.query(sql, p)) as Record<string, string>[];
const demoOrg = async () => (await q("SELECT id FROM organizations WHERE code = 'DTSOLAR'"))[0].id;
const fixtureAlert = async () => (await q('SELECT id, status FROM alerts WHERE organization_id = ? AND fixture_key = ?', [await demoOrg(), FIXTURE_ALERT_KEY]))[0];

type Tenant = { orgId: string; token: string; customerId: string; siteId: string; ticketId: string; fileId: string; filePath: string };
let tenant: Tenant;
const snapshot = async (t: Tenant) => {
  const tables = await tenantTablesInDeleteOrder(ds);
  const out: Record<string, unknown> = {};
  for (const tbl of tables) out[tbl] = await q(`SELECT * FROM \`${tbl}\` WHERE organization_id = ? ORDER BY id`, [t.orgId]).catch(() => q(`SELECT * FROM \`${tbl}\` WHERE organization_id = ?`, [t.orgId]));
  return JSON.stringify(out);
};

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
  // A real company signup (non-demo) with a customer, site, ticket and an uploaded file.
  const code = `RS${stamp}`.toUpperCase();
  const su = await http.post('/api/v1/auth/signup').send({ organizationName: 'Công ty Thử Reset', organizationCode: code, fullName: 'Chủ Thử', email: 'owner@reset.vn', password: 'matkhau123' }).expect(201);
  const token = su.body.accessToken as string;
  const orgId = (await q('SELECT id FROM organizations WHERE code = ?', [code]))[0].id;
  const customerId = (await http.post('/api/v1/customers').set(bearer(token)).send({ name: 'Khách Reset' }).expect(201)).body.id;
  const siteId = (await http.post('/api/v1/sites').set(bearer(token)).send({ customerId, name: 'Site Reset', capacityKwp: 300, connectorVendor: 'growatt', simulationProfile: 'output_drop' }).expect(201)).body.id;
  const ticketId = (await http.post('/api/v1/tickets').set(bearer(token)).send({ siteId, title: 'Phiếu Reset' }).expect(201)).body.id;
  const up = await http.post('/api/v1/files').set(bearer(token)).field('module', 'documents').field('entityType', 'customer').field('entityId', customerId)
    .attach('file', Buffer.from('non-demo bytes'), { filename: 'a.pdf', contentType: 'application/pdf' }).expect(201);
  const filePath = (await q('SELECT relative_path p FROM files WHERE id = ?', [up.body.id]))[0].p;
  tenant = { orgId, token, customerId, siteId, ticketId, fileId: up.body.id, filePath };
});
afterAll(async () => {
  if (tenant) {
    for (const t of await tenantTablesInDeleteOrder(ds)) await ds.query(`DELETE FROM \`${t}\` WHERE organization_id = ?`, [tenant.orgId]);
    await ds.query('DELETE FROM organizations WHERE id = ?', [tenant.orgId]);
  }
  if (TOKENS.length) await ds.query(`DELETE FROM demo_resets WHERE token_hash IN (${TOKENS.map(() => '?').join(',')})`, TOKENS);
  await app.close();
  rmSync(STORAGE, { recursive: true, force: true });
});

describe('demo reset (#191)', () => {
  it('(c) with the token unset or blank nothing happens', async () => {
    const before = Number((await q('SELECT COUNT(*) n FROM demo_resets'))[0].n);
    const org = await demoOrg();
    await q("INSERT INTO customers (organization_id, code, name) VALUES (?, 'UNSET1', 'unset marker')", [org]);
    for (const t of [undefined, '', '   ']) expect((await run(t)).status).toBe('skipped-unset');
    expect(Number((await q('SELECT COUNT(*) n FROM demo_resets'))[0].n)).toBe(before);
    expect((await q("SELECT id FROM customers WHERE code = 'UNSET1'")).length).toBe(1);
    await q("DELETE FROM customers WHERE code = 'UNSET1' AND organization_id = ?", [org]);
    expect(lines).toContain('DEMO_RESET_TOKEN not set, demo reset skipped');
  });

  it('table list is derived from the schema and covers every entity that has organization_id', async () => {
    const order = await tenantTablesInDeleteOrder(ds);
    const fromEntities = ds.entityMetadatas.filter((m) => m.tableName !== 'organizations' && m.columns.some((c) => c.databaseName === 'organization_id')).map((m) => m.tableName);
    expect(order).toEqual(expect.arrayContaining(fromEntities));
    // Tables created by raw migration without an entity are still picked up from the schema; a new one must be reviewed here on purpose.
    expect(order.filter((t) => !fromEntities.includes(t))).toEqual(['ticket_sequences']);
    expect(order.indexOf('users')).toBeLessThan(order.indexOf('roles')); // FK users.role_id -> roles: child first
    expect(order).not.toContain('organizations');
    expect(order).not.toContain('demo_resets');
  });

  it('(a)(b)(d) resets once, restores the seeded alert, leaves non-demo data intact, and a repeat is a no-op', async () => {
    const org = await demoOrg();
    const before = await snapshot(tenant);
    const bytes = readFileSync(join(STORAGE, tenant.filePath));
    // Consume the demo: resolve the seeded alert, add demo-only rows, plus a demo file.
    await q("UPDATE alerts SET status = 'da_xu_ly' WHERE organization_id = ? AND fixture_key = ?", [org, FIXTURE_ALERT_KEY]);
    await q("INSERT INTO customers (organization_id, code, name) VALUES (?, 'GONE1', 'demo-only before reset')", [org]);
    const seededFile = (await q('SELECT relative_path p FROM files WHERE organization_id = ? AND stored_name LIKE \'seed-%\' LIMIT 1', [org]))[0]?.p;
    expect(seededFile).toBeTruthy();
    expect((await fixtureAlert()).status).toBe('da_xu_ly');

    const t1 = tok('one');
    const r = await run(t1);
    expect(r.status).toBe('reset');
    if (r.status === 'reset') expect(r.orgs).toEqual(expect.arrayContaining(['DTSOLAR', 'DEMO2']));
    expect(lines.some((l) => l.startsWith('Demo reset done: orgs ') && l.includes('DTSOLAR') && l.includes('DEMO2'))).toBe(true);

    // (d)
    expect((await fixtureAlert()).status).toBe('mo');
    expect((await q('SELECT id FROM alert_analyses WHERE organization_id = ? AND alert_id = ?', [org, (await fixtureAlert()).id])).length).toBeGreaterThan(0);
    expect((await q("SELECT id FROM customers WHERE code = 'GONE1'")).length).toBe(0);
    expect(existsSync(join(STORAGE, seededFile))).toBe(true); // the seed rewrote the demo attachment
    expect((await q('SELECT id FROM tickets WHERE organization_id = ?', [org])).length).toBeGreaterThan(0);
    // (a) the non-demo company: same rows, same file row, same bytes
    expect(await snapshot(tenant)).toBe(before);
    expect(readFileSync(join(STORAGE, tenant.filePath)).equals(bytes)).toBe(true);
    expect((await q('SELECT id FROM files WHERE id = ?', [tenant.fileId])).length).toBe(1);

    // (b) same token again: skipped, nothing changes (a demo row created after the first reset survives)
    await q("INSERT INTO customers (organization_id, code, name) VALUES (?, 'KEEP1', 'created after reset')", [org]);
    await q("UPDATE alerts SET status = 'da_xu_ly' WHERE organization_id = ? AND fixture_key = ?", [org, FIXTURE_ALERT_KEY]);
    const again = await run(t1);
    expect(again.status).toBe('skipped-consumed');
    expect(lines.some((l) => l.startsWith('DEMO_RESET_TOKEN already consumed at ') && l.endsWith(', skipped'))).toBe(true);
    expect((await q("SELECT id FROM customers WHERE code = 'KEEP1'")).length).toBe(1);
    expect((await fixtureAlert()).status).toBe('da_xu_ly');
    expect((await q('SELECT COUNT(*) n FROM demo_resets WHERE token_hash = ?', [hashToken(t1)]))[0].n).toBe('1');
    expect((await q('SELECT token_hash FROM demo_resets WHERE token_hash = ?', [t1])).length).toBe(0); // only the hash is stored

    // a different token resets again and heals both rows
    expect((await run(tok('two'))).status).toBe('reset');
    expect((await q("SELECT id FROM customers WHERE code = 'KEEP1'")).length).toBe(0);
    expect((await fixtureAlert()).status).toBe('mo');
    expect(await snapshot(tenant)).toBe(before);
  }, 120000);

  it('(e) refuses, with a non-zero exit from the CLI, when no is_demo=1 org exists', async () => {
    const o = buildDataSourceOptions() as { host: string; port: number };
    const name = `helio_r191_nodemo_${process.pid}`;
    const root = await new DataSource({ type: 'mysql', host: o.host, port: o.port, username: 'root', password: process.env.MYSQL_ROOT_PASSWORD ?? 'dev_root_pw' }).initialize();
    try {
      await root.query(`CREATE DATABASE \`${name}\` CHARACTER SET utf8mb4`);
      const scratch = await new DataSource({ ...(buildDataSourceOptions() as MysqlConnectionOptions), database: name, username: 'root', password: process.env.MYSQL_ROOT_PASSWORD ?? 'dev_root_pw' }).initialize();
      await scratch.runMigrations();
      await scratch.query("INSERT INTO organizations (code, name, is_demo) VALUES ('REALCO', 'Real Co', 0)");
      await expect(runDemoReset(scratch, { token: 'x', storageRoot: STORAGE, reseed: async () => undefined, log: () => undefined })).rejects.toBeInstanceOf(DemoResetError);
      expect(Number((await scratch.query('SELECT COUNT(*) n FROM organizations'))[0].n)).toBe(1);
      expect(Number((await scratch.query('SELECT COUNT(*) n FROM demo_resets'))[0].n)).toBe(0); // refusal consumes nothing
      await scratch.destroy();
      const env = { ...process.env, DB_NAME: name, DB_USER: 'root', DB_PASSWORD: process.env.MYSQL_ROOT_PASSWORD ?? 'dev_root_pw', DEMO_RESET_TOKEN: 'cli-token' };
      const cli = spawnSync(process.execPath, ['-r', 'ts-node/register/transpile-only', 'src/database/seeds/demo-reset.ts'], { env, encoding: 'utf8', cwd: join(__dirname, '..') });
      expect(cli.status).toBe(1);
      expect(cli.stderr).toContain('no organization with is_demo = 1');
    } finally {
      await root.query(`DROP DATABASE IF EXISTS \`${name}\``);
      await root.destroy();
    }
  }, 120000);

  it('refuses a reset when SEED_DEMO=false (would leave the demo empty)', () => {
    const cli = spawnSync(process.execPath, ['-r', 'ts-node/register/transpile-only', 'src/database/seeds/demo-reset.ts'], { env: { ...process.env, SEED_DEMO: 'false', DEMO_RESET_TOKEN: 'x' }, encoding: 'utf8', cwd: join(__dirname, '..') });
    expect(cli.status).toBe(1);
    expect(readEnv().storageRoot).toBe(STORAGE);
  });
});
