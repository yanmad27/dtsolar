import 'reflect-metadata';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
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
import { DemoResetError, type DemoResetOptions, hashToken, runDemoReset, tenantTablesInDeleteOrder } from '../src/database/seeds/demo-reset';
import { runSeed } from '../src/database/seeds/seed';
import { bearer, loginToken } from './helpers';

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
const run = (token: string | undefined, extra: Partial<DemoResetOptions> = {}) => runDemoReset(ds, { token, storageRoot: STORAGE, reseed: runSeed, log: (l) => lines.push(l), ...extra });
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

  it('(1) holds only the demo org rows: another tenant can insert (org, customer) while the reset transaction is open', async () => {
    let probe = 'not run';
    const r = await run(tok('lock'), {
      beforeCommit: async () => {
        const insert = (async () => {
          const code = `LK${stamp}`.toUpperCase();
          const o = (await ds.query('INSERT INTO organizations (code, name, is_demo) VALUES (?, ?, 0)', [code, 'lock probe'])) as { insertId: number };
          await ds.query("INSERT INTO customers (organization_id, code, name) VALUES (?, 'LK', 'lock probe')", [o.insertId]);
          await ds.query('DELETE FROM customers WHERE organization_id = ?', [o.insertId]);
          await ds.query('DELETE FROM organizations WHERE id = ?', [o.insertId]);
          return 'inserted';
        })();
        probe = await Promise.race([insert, new Promise<string>((res) => setTimeout(() => res('BLOCKED'), 5000))]);
      },
    });
    expect(r.status).toBe('reset');
    expect(probe).toBe('inserted');
  }, 120000);

  it('(2) refuses, consuming nothing, when a non-demo row references a demo row through a foreign key', async () => {
    const org = await demoOrg();
    const fam = (await ds.query('INSERT INTO refresh_token_families (organization_id, user_id) VALUES (?, 1)', [org])) as { insertId: number };
    const bad = (await ds.query("INSERT INTO refresh_tokens (organization_id, user_id, family_id, token_hash, expires_at) VALUES (?, 1, ?, ?, NOW())", [tenant.orgId, fam.insertId, `${stamp}`.padEnd(64, 'f')])) as { insertId: number };
    await q("INSERT INTO customers (organization_id, code, name) VALUES (?, 'FKGUARD', 'must survive')", [org]);
    const t = tok('fk');
    try {
      await expect(run(t)).rejects.toThrow(/refresh_tokens.*non-demo/);
      expect((await q('SELECT id FROM demo_resets WHERE token_hash = ?', [hashToken(t)])).length).toBe(0);
      expect((await q("SELECT id FROM customers WHERE code = 'FKGUARD'")).length).toBe(1);
      expect((await q('SELECT id FROM refresh_tokens WHERE id = ?', [bad.insertId])).length).toBe(1);
    } finally {
      await ds.query('DELETE FROM refresh_tokens WHERE id = ?', [bad.insertId]);
      await ds.query('DELETE FROM refresh_token_families WHERE id = ?', [fam.insertId]);
      await ds.query("DELETE FROM customers WHERE code = 'FKGUARD' AND organization_id = ?", [org]);
    }
  });

  it('(3) a failed re-seed leaves the reset committed; the same token resumes without deleting again and ends done', async () => {
    const org = await demoOrg();
    const t = tok('resume');
    await expect(run(t, { reseed: async () => { throw new Error('boom'); } })).rejects.toThrow(/reset committed; redeploy to finish \(resumes automatically\)/);
    const [row] = await q('SELECT status FROM demo_resets WHERE token_hash = ?', [hashToken(t)]);
    expect(row.status).toBe('committed');
    await q("INSERT INTO customers (organization_id, code, name) VALUES (?, 'AFTER1', 'created between runs')", [org]);
    const r = await run(t);
    expect(r.status).toBe('resumed');
    expect((await q("SELECT id FROM customers WHERE code = 'AFTER1'")).length).toBe(1); // no second delete
    expect((await fixtureAlert()).status).toBe('mo');
    expect((await q('SELECT status, done_at FROM demo_resets WHERE token_hash = ?', [hashToken(t)]))[0].status).toBe('done');
    expect((await run(t)).status).toBe('skipped-consumed');
    await q("DELETE FROM customers WHERE code = 'AFTER1' AND organization_id = ?", [org]);
  }, 120000);

  it('(3) file removal is best-effort, and a demo file uploaded before the reset is really gone from disk', async () => {
    const adm = await loginToken(app, 'DTSOLAR', 'admin@dtsolar.vn');
    const cust = (await q('SELECT id FROM customers WHERE organization_id = ? LIMIT 1', [await demoOrg()]))[0].id;
    const up = await http.post('/api/v1/files').set(bearer(adm)).field('module', 'documents').field('entityType', 'customer').field('entityId', cust)
      .attach('file', Buffer.from('demo upload'), { filename: 'd.pdf', contentType: 'application/pdf' }).expect(201);
    const rel = (await q('SELECT relative_path p FROM files WHERE id = ?', [up.body.id]))[0].p;
    expect(existsSync(join(STORAGE, rel))).toBe(true);
    const t = tok('files');
    // one file's removal throws: logged, reset still succeeds
    const r = await run(t, { removeFile: async (abs) => { if (abs.includes('seed-')) throw new Error('EACCES simulated'); rmSync(abs); } });
    expect(r.status).toBe('reset');
    expect(lines.some((l) => l.includes('could not remove file') && l.includes('EACCES simulated'))).toBe(true);
    expect(existsSync(join(STORAGE, rel))).toBe(false);
    expect(readFileSync(join(STORAGE, tenant.filePath)).toString()).toBe('non-demo bytes');
  }, 120000);

  it('(4) never removes through symlinks, `..` or absolute paths', async () => {
    const org = await demoOrg();
    const outside = mkdtempSync(join(tmpdir(), 'dt-outside-'));
    const victim = join(outside, 'victim.txt');
    writeFileSync(victim, 'keep me');
    mkdirSync(join(STORAGE, 'evil'), { recursive: true });
    symlinkSync(victim, join(STORAGE, 'evil', 'link.txt')); // target is a symlink to a file outside
    symlinkSync(outside, join(STORAGE, 'evil', 'dir')); // parent dir is a symlink to a dir outside
    const mk = (p: string) => q("INSERT INTO files (organization_id, module, entity_type, original_name, stored_name, mime_type, file_size, relative_path, uploaded_by) VALUES (?, 'documents', 'customer', 'x', 'x', 'text/plain', 1, ?, 1)", [org, p]);
    for (const p of ['evil/link.txt', 'evil/dir/victim.txt', `../${outside.split('/').pop()}/victim.txt`, victim, '']) await mk(p);
    const r = await run(tok('sym'));
    expect(r.status).toBe('reset');
    expect(existsSync(victim)).toBe(true);
    expect(lines.filter((l) => l.includes('could not remove file')).length).toBeGreaterThanOrEqual(4);
    rmSync(outside, { recursive: true, force: true });
    rmSync(join(STORAGE, 'evil'), { recursive: true, force: true });
  }, 120000);

  it('(5) SEED_DEMO=false only blocks a NEW reset; a consumed or unset token is still a plain skip', async () => {
    const t = tok('sd');
    expect((await run(t)).status).toBe('reset');
    expect((await run(t, { seedDemo: false })).status).toBe('skipped-consumed');
    expect((await run('', { seedDemo: false })).status).toBe('skipped-unset');
    await expect(run(tok('sd2'), { seedDemo: false })).rejects.toThrow(/SEED_DEMO=false/);
  }, 120000);

  it('(P2) two concurrent runs with the same new token: exactly one deletes, both end without error, status done', async () => {
    const org = await demoOrg();
    await q("INSERT INTO customers (organization_id, code, name) VALUES (?, 'CONC1', 'before')", [org]);
    const t = tok('conc');
    let deletes = 0;
    const hook = async () => { deletes++; };
    const [a, b] = await Promise.all([run(t, { beforeCommit: hook }), run(t, { beforeCommit: hook })]);
    expect(deletes).toBe(1);
    expect([a.status, b.status].sort()).toEqual(['reset', 'skipped-consumed']);
    expect((await q('SELECT status FROM demo_resets WHERE token_hash = ?', [hashToken(t)]))[0].status).toBe('done');
    expect((await q("SELECT id FROM customers WHERE code = 'CONC1'")).length).toBe(0);
  }, 120000);

  it('(P2) fails with a clear error when the named lock cannot be acquired in time', async () => {
    const holder = ds.createQueryRunner();
    await holder.connect();
    try {
      await holder.query("SELECT GET_LOCK('dtsolar_demo_reset', 5)");
      await expect(run(tok('lockto'), { lockTimeoutSeconds: 1 })).rejects.toThrow(/Could not acquire the demo reset lock/);
    } finally {
      await holder.query("SELECT RELEASE_LOCK('dtsolar_demo_reset')");
      await holder.release();
    }
  }, 60000);

  it('(P2) a non-demo child inserted against a demo parent during the reset blocks, then fails on the FK; nothing non-demo is lost', async () => {
    const org = await demoOrg();
    const fam = (await ds.query('INSERT INTO refresh_token_families (organization_id, user_id) VALUES (?, 1)', [org])) as { insertId: number };
    const before = await snapshot(tenant);
    const hash = `${stamp}x`.padEnd(64, 'e');
    let late: Promise<'inserted' | 'fk-error'> | undefined;
    let pendingAfterWait = false;
    const r = await run(tok('fkrace'), {
      afterPreflight: async () => {
        late = ds.query('INSERT INTO refresh_tokens (organization_id, user_id, family_id, token_hash, expires_at) VALUES (?, 1, ?, ?, NOW())', [tenant.orgId, fam.insertId, hash]).then(() => 'inserted' as const, () => 'fk-error' as const);
        pendingAfterWait = (await Promise.race([late, new Promise((res) => setTimeout(() => res('pending'), 1500))])) === 'pending';
      },
    });
    expect(r.status).toBe('reset');
    expect(pendingAfterWait).toBe(true); // it was blocked behind the parent lock
    expect(await late).toBe('fk-error'); // and failed once the parent was gone, instead of being cascade-deleted
    expect((await q('SELECT id FROM refresh_tokens WHERE token_hash = ?', [hash])).length).toBe(0);
    expect(await snapshot(tenant)).toBe(before);
  }, 120000);

  it('(P3) refuses, consuming nothing, when an org-less table cascades from a tenant table', async () => {
    await ds.query('CREATE TABLE `tmp_r191_child` (`id` bigint UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY, `customer_id` bigint UNSIGNED NOT NULL, CONSTRAINT `fk_tmp_r191` FOREIGN KEY (`customer_id`) REFERENCES `customers`(`id`) ON DELETE CASCADE) ENGINE=InnoDB');
    const t = tok('orgless');
    try {
      await expect(run(t)).rejects.toThrow(/tmp_r191_child.*no organization_id/);
      expect((await q('SELECT id FROM demo_resets WHERE token_hash = ?', [hashToken(t)])).length).toBe(0);
    } finally {
      await ds.query('DROP TABLE `tmp_r191_child`');
    }
  });

  it('(e) refuses, with a non-zero exit from the CLI, when no is_demo=1 org exists', async () => {
    const o = buildDataSourceOptions() as { host: string; port: number };
    const name = `dtsolar_r191_nodemo_${process.pid}`;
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
