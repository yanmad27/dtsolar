import 'reflect-metadata';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { loadEnv } from '../src/config/env';
import { quoteId } from '../src/core/sql';
import { hashToken, PRESERVED_TABLES, runDemoReset, tenantTablesInDeleteOrder } from '../src/database/seeds/demo-reset';
import { CredentialVault } from '../src/modules/integrations/credential-vault';
import { runSeed } from '../src/database/seeds/seed';
import { DEMO_CAP_MESSAGE, DEMO_LOCK_MESSAGE, DEMO_NATIVE_ONLY_MESSAGE, DEMO_OAUTH_DONE_MESSAGE, DEMO_SITE_LOCKED_MESSAGE } from '../src/modules/integrations/demo-allowance';
import { bearer, loginToken } from './helpers';

loadEnv();
const STORAGE = mkdtempSync(join(tmpdir(), 'dt-demo-allow-'));
process.env.STORAGE_ROOT = STORAGE;
process.env.INTEGRATIONS_ENCRYPTION_KEY ||= 'a'.repeat(64);

let app: INestApplication;
let ds: DataSource;
let http: ReturnType<typeof request>;
let token: string;
let demo2Token: string;
const stamp = Date.now().toString(36);
const q = async (sql: string, p: unknown[] = []) => (await ds.query(sql, p)) as Record<string, string>[];
const setAllow = (code: string, v: boolean) => ds.query('UPDATE organizations SET allow_real_connections = $1 WHERE code = $2', [v, code]);
const mkSite = async (t: string, customerId: string, name: string) => (await http.post('/api/v1/sites').set(bearer(t)).send({ customerId, name, capacityKwp: 50, connectorVendor: 'growatt', simulationProfile: 'output_drop' }).expect(201)).body.id as string;
const bridge = (siteId: string) => ({ siteId, vendor: 'solax', mode: 'bridge', externalPlantId: '12345', config: {}, credentials: {} });
const native = (siteId: string) => ({ siteId, vendor: 'solax', mode: 'native', externalPlantId: '12345', config: { region: 'eu' }, credentials: { clientId: 'cid-test', clientSecret: 'secret-test' } });

let customerId: string; let siteA: string; let siteB: string; let simSite: string; let connId: string; let demo2Customer: string; let demo2Site: string;
const orgId = async (code: string) => (await q('SELECT id FROM organizations WHERE code = $1', [code]))[0].id;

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
  customerId = (await http.post('/api/v1/customers').set(bearer(token)).send({ name: `Khách PoC ${stamp}` }).expect(201)).body.id;
  siteA = await mkSite(token, customerId, `PoC A ${stamp}`);
  siteB = await mkSite(token, customerId, `PoC B ${stamp}`);
  simSite = await mkSite(token, customerId, `PoC Sim ${stamp}`);
  demo2Customer = (await http.post('/api/v1/customers').set(bearer(demo2Token)).send({ name: `Khách D2 ${stamp}` }).expect(201)).body.id;
  demo2Site = await mkSite(demo2Token, demo2Customer, `D2 ${stamp}`);
});

afterAll(async () => {
  await setAllow('DTSOLAR', true); // the migration's state
  const sites = [siteA, siteB, simSite, demo2Site].filter(Boolean);
  for (const t of await tenantTablesInDeleteOrder(ds)) {
    for (const col of ['site_id', 'customer_id']) await ds.query(`DELETE FROM ${quoteId(t)} WHERE ${quoteId(col)} = ANY($1::bigint[])`, [[...sites, customerId, demo2Customer].filter(Boolean)]).catch(() => undefined);
  }
  for (const t of ['sites', 'customers']) await ds.query(`DELETE FROM ${quoteId(t)} WHERE id = ANY($1::bigint[])`, [[...sites, customerId, demo2Customer].filter(Boolean)]).catch(() => undefined);
  await app.close();
});

describe('flag provenance', () => {
  it('the column is NOT NULL default false and only DTSOLAR carries it after migration + seed (no hand-set flag)', async () => {
    const col = (await q("SELECT column_default d, is_nullable n FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = 'organizations' AND column_name = 'allow_real_connections'"))[0];
    expect(col.d).toBe('false');
    expect(col.n).toBe('NO');
    expect((await q("SELECT COUNT(*) n FROM organizations WHERE allow_real_connections = true AND code <> 'DTSOLAR'"))[0].n).toBe('0');
    expect((await http.get('/api/v1/auth/me').set(bearer(token)).expect(200)).body.allowRealConnections).toBe(true);
    expect((await http.get('/api/v1/auth/me').set(bearer(demo2Token)).expect(200)).body.allowRealConnections).toBe(false);
  });

  it('a fresh DB (migration ran before DTSOLAR existed, flag false) is converged by the seed; DEMO2 never is', async () => {
    await setAllow('DTSOLAR', false);
    await runSeed(ds);
    expect((await q("SELECT allow_real_connections f FROM organizations WHERE code = 'DTSOLAR'"))[0].f).toBe(true);
    expect((await q("SELECT allow_real_connections f FROM organizations WHERE code = 'DEMO2'"))[0].f).toBe(false);
  });
});

describe('create gate', () => {
  it('a demo org without the allowance keeps the 409', async () => {
    const r = await http.post('/api/v1/integrations').set(bearer(demo2Token)).send(native(demo2Site)).expect(409);
    expect(r.body.message).toContain('tổ chức riêng');
  });

  it('a flagged demo org refuses bridge mode, then allows exactly one native connection; a second is refused', async () => {
    const b = await http.post('/api/v1/integrations').set(bearer(token)).send(bridge(siteA)).expect(409);
    expect(b.body.message).toBe(DEMO_NATIVE_ONLY_MESSAGE);
    expect((await q('SELECT COUNT(*) n FROM vendor_connections WHERE site_id = $1', [siteA]))[0].n).toBe('0');
    connId = (await http.post('/api/v1/integrations').set(bearer(token)).send(native(siteA)).expect(201)).body.id;
    expect((await q('SELECT telemetry_source t FROM sites WHERE id = $1', [siteA]))[0].t).toBe('vendor');
    const r = await http.post('/api/v1/integrations').set(bearer(token)).send(native(siteB)).expect(409);
    expect(r.body.message).toBe(DEMO_CAP_MESSAGE);
    expect((await q('SELECT telemetry_source t FROM sites WHERE id = $1', [siteB]))[0].t).toBe('simulated');
  });
});

describe('lock', () => {
  it('enable/disable, credentials and config are refused with the fixed message; list reports locked', async () => {
    for (const [method, path, body] of [
      ['patch', `/api/v1/integrations/${connId}`, { enabled: false }],
      ['patch', `/api/v1/integrations/${connId}/credentials`, { credentials: { clientId: 'x', clientSecret: 'y' } }],
      ['patch', `/api/v1/integrations/${connId}/config`, { config: { region: 'eu' }, externalPlantId: '999' }],
    ] as const) {
      const r = await http[method](path).set(bearer(token)).send(body).expect(409);
      expect(r.body.message).toBe(DEMO_LOCK_MESSAGE);
    }
    expect((await q('SELECT enabled e, external_plant_id p FROM vendor_connections WHERE id = $1', [connId]))[0]).toEqual({ e: true, p: '12345' });
    const list = (await http.get('/api/v1/integrations').set(bearer(token)).expect(200)).body as { id: string; locked: boolean }[];
    expect(list.find((c) => c.id === connId)?.locked).toBe(true);
  });

  it('sync is not blocked by the lock', async () => {
    const r = await http.post(`/api/v1/integrations/${connId}/sync`).set(bearer(token));
    expect(r.body.message).not.toBe(DEMO_LOCK_MESSAGE);
  });

  it('the site (and so its customer) cannot be deleted', async () => {
    const r = await http.delete(`/api/v1/sites/${siteA}`).set(bearer(token)).expect(409);
    expect(r.body.message).toBe(DEMO_SITE_LOCKED_MESSAGE);
    await http.delete(`/api/v1/customers/${customerId}`).set(bearer(token)).expect(409); // still owns live sites
    expect((await q('SELECT COUNT(*) n FROM sites WHERE id = $1 AND deleted_at IS NULL', [siteA]))[0].n).toBe('1');
    expect((await q('SELECT COUNT(*) n FROM devices WHERE site_id = $1 AND deleted_at IS NOT NULL', [siteA]))[0].n).toBe('0');
    await http.delete(`/api/v1/sites/${simSite}`).set(bearer(token)).expect(204); // a simulated site of the same org is still deletable
    simSite = '';
  });

  it('a non-demo org is unaffected (edit and delete still work)', async () => {
    const su = await http.post('/api/v1/auth/signup').send({ organizationName: 'Thử Khóa', organizationCode: `LK${stamp}`.toUpperCase(), fullName: 'Chủ', email: 'o@lock.vn', password: 'matkhau123' }).expect(201);
    const t = su.body.accessToken as string;
    const cid = (await http.post('/api/v1/customers').set(bearer(t)).send({ name: 'K' }).expect(201)).body.id;
    const sid = await mkSite(t, cid, 'S');
    const id = (await http.post('/api/v1/integrations').set(bearer(t)).send(bridge(sid)).expect(201)).body.id;
    await http.patch(`/api/v1/integrations/${id}`).set(bearer(t)).send({ enabled: false }).expect(204);
    expect((await http.get('/api/v1/integrations').set(bearer(t)).expect(200)).body[0].locked).toBe(false);
    await http.delete(`/api/v1/sites/${sid}`).set(bearer(t)).expect(204);
    const oid = await orgId(`LK${stamp}`.toUpperCase());
    for (const tb of await tenantTablesInDeleteOrder(ds)) await ds.query(`DELETE FROM ${quoteId(tb)} WHERE organization_id = $1`, [oid]);
    await ds.query('DELETE FROM organizations WHERE id = $1', [oid]);
  });
});

describe('solax OAuth off-switch (flagged demo org)', () => {
  const stateOf = (url: string) => new URL(url).searchParams.get('state')!;
  it('is off by default; a state minted while on is refused after switching off; switching on restores it', async () => {
    await ds.query("UPDATE organizations SET solax_oauth_enabled = false WHERE code = 'DTSOLAR'");
    await http.post(`/api/v1/integrations/${connId}/solax/authorize`).set(bearer(token)).expect(409);
    await ds.query("UPDATE organizations SET solax_oauth_enabled = true WHERE code = 'DTSOLAR'");
    const minted = stateOf((await http.post(`/api/v1/integrations/${connId}/solax/authorize`).set(bearer(token)).expect(200)).body.authorizeUrl);
    await ds.query("UPDATE organizations SET solax_oauth_enabled = false WHERE code = 'DTSOLAR'");
    const cb = await http.get('/api/v1/integrations/solax/oauth/callback').query({ code: 'x', state: minted }).expect(302);
    expect(cb.headers.location).toContain('reason=oauth_disabled');
  });
});

describe('solax OAuth binding (one sign-in only)', () => {
  beforeAll(async () => { await ds.query("UPDATE organizations SET solax_oauth_enabled = true WHERE code = 'DTSOLAR'"); });
  afterAll(async () => { await ds.query("UPDATE organizations SET solax_oauth_enabled = false WHERE code = 'DTSOLAR'"); });
  const stateOf = (url: string) => new URL(url).searchParams.get('state')!;
  it('authorize works while no refresh token exists; once OAuth completed, authorize and the callback refuse', async () => {
    const first = await http.post(`/api/v1/integrations/${connId}/solax/authorize`).set(bearer(token)).expect(200);
    const pendingState = stateOf(first.body.authorizeUrl);
    // a second state minted before the sign-in completes (a concurrent flow)
    const second = stateOf((await http.post(`/api/v1/integrations/${connId}/solax/authorize`).set(bearer(token)).expect(200)).body.authorizeUrl);
    // simulate one completed OAuth: tokens sealed into the credentials
    const vault = app.get(CredentialVault);
    const org = await orgId('DTSOLAR');
    await ds.query('UPDATE vendor_connections SET encrypted_credentials = $1 WHERE id = $2', [vault.seal({ clientId: 'cid-test', clientSecret: 'secret-test', refreshToken: 'r', accessToken: 'a', accessTokenExpiresAt: new Date(Date.now() + 3600_000).toISOString() }, org, siteA), connId]);
    const r = await http.post(`/api/v1/integrations/${connId}/solax/authorize`).set(bearer(token)).expect(409);
    expect(r.body.message).toBe(DEMO_OAUTH_DONE_MESSAGE);
    const cb = await http.get('/api/v1/integrations/solax/oauth/callback').query({ code: 'x', state: second }).expect(302);
    expect(cb.headers.location).toContain('reason=oauth_completed');
    const cb2 = await http.get('/api/v1/integrations/solax/oauth/callback').query({ code: 'x', state: pendingState }).expect(302);
    expect(cb2.headers.location).toContain('reason=oauth_completed');
  });
});

describe('simulator and demo reset', () => {
  it('the telemetry endpoint refuses a vendor site', async () => {
    await http.post(`/api/v1/sites/${siteA}/telemetry/simulate`).set(bearer(token)).send({}).expect(409);
  });

  it('preserved tables have no FK to a wiped table (real migrated schema)', async () => {
    const fks = await q("SELECT cl.relname t, pcl.relname p FROM pg_constraint con JOIN pg_class cl ON cl.oid = con.conrelid JOIN pg_class pcl ON pcl.oid = con.confrelid JOIN pg_namespace n ON n.oid = cl.relnamespace WHERE con.contype = 'f' AND con.conparentid = 0 AND n.nspname = current_schema() AND cl.relname = ANY($1::text[])", [[...PRESERVED_TABLES]]);
    const allowed = new Set<string>([...PRESERVED_TABLES, 'organizations']);
    expect(fks.filter((f) => !allowed.has(f.p))).toEqual([]);
  });

  it('a reset + seed keeps the vendor site, connection, device, readings and customer, wipes simulated sites, and the seed stays idempotent and writes nothing per-site for it', async () => {
    const org = await orgId('DTSOLAR');
    const serial = `POC-${stamp}`.toUpperCase();
    // Worst case for the seed: the vendor site carries the slug of a NAMED seeded site (alerts, summaries, tickets, aggregates, telemetry are all keyed by slug).
    await ds.query("UPDATE sites SET slug = 'tay-ninh-old' WHERE organization_id = $1 AND slug = 'tay-ninh'", [org]);
    await ds.query("UPDATE sites SET slug = 'tay-ninh' WHERE id = $1", [siteA]);
    const dev = (await ds.query("INSERT INTO devices (organization_id, site_id, type, vendor, model, serial, status, created_by, updated_by) VALUES ($1, $2, 'inverter', 'solax', 'X1', $3, 'online', 1, 1) RETURNING id", [org, siteA, serial])) as { id: string }[];
    await ds.query("INSERT INTO vendor_readings (organization_id, connection_id, site_id, device_id, recorded_at, status, metrics) VALUES ($1, $2, $3, $4, now(), 'online', '{}')", [org, connId, siteA, dev[0].id]);
    const count = async (sql: string, p: unknown[]) => Number((await q(sql, p))[0].n);
    const tok = `jest-${stamp}-allow`;
    const lines: string[] = [];
    try {
      const res = await runDemoReset(ds, { token: tok, storageRoot: STORAGE, reseed: runSeed, log: (l) => lines.push(l) });
      expect(res.status).toBe('reset');
      expect(lines.join('\n')).toContain('preserving 1 vendor-mode site');
      expect(lines.join('\n')).toMatch(/kept rows sites=1 customers=1 devices=1 vendor_connections=1 vendor_readings=1/);
      expect(await count("SELECT COUNT(*) n FROM sites WHERE id = $1 AND telemetry_source = 'vendor' AND deleted_at IS NULL", [siteA])).toBe(1);
      expect(await count('SELECT COUNT(*) n FROM vendor_connections WHERE id = $1 AND organization_id = $2', [connId, org])).toBe(1);
      expect(await count('SELECT COUNT(*) n FROM devices WHERE site_id = $1 AND serial = $2', [siteA, serial])).toBe(1);
      expect(await count('SELECT COUNT(*) n FROM vendor_readings WHERE connection_id = $1', [connId])).toBe(1);
      expect(await count('SELECT COUNT(*) n FROM customers WHERE id = $1', [customerId])).toBe(1);
      expect(await count('SELECT COUNT(*) n FROM sites WHERE id = $1', [siteB])).toBe(0);
      // attribution to wiped users is cleared on kept rows
      expect(await count('SELECT COUNT(*) n FROM devices WHERE site_id = $1 AND (created_by IS NOT NULL OR updated_by IS NOT NULL)', [siteA])).toBe(0);
      const perSite = async () => {
        let n = 0;
        for (const t of await tenantTablesInDeleteOrder(ds)) {
          if ([...PRESERVED_TABLES].includes(t as never)) continue; // preserved tables (incl. the real site's stage history, #411) are kept, not seeded
          const has = await count("SELECT COUNT(*) n FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = $1 AND column_name = 'site_id'", [t]);
          if (has) n += await count(`SELECT COUNT(*) n FROM ${quoteId(t)} WHERE site_id = $1`, [siteA]);
        }
        return n;
      };
      // no seeded alerts, summaries, aggregates, tickets, telemetry... for the vendor site
      expect(await perSite()).toBe(0);
      const sitesBefore = await count('SELECT COUNT(*) n FROM sites WHERE organization_id = $1', [org]);
      await runSeed(ds);
      expect(await count('SELECT COUNT(*) n FROM sites WHERE organization_id = $1', [org])).toBe(sitesBefore);
      expect(await count('SELECT COUNT(*) n FROM customers WHERE id = $1', [customerId])).toBe(1);
      expect(await count('SELECT COUNT(*) n FROM devices WHERE site_id = $1', [siteA])).toBe(1);
      expect(await perSite()).toBe(0);
    } finally {
      await ds.query('DELETE FROM demo_resets WHERE token_hash = $1', [hashToken(tok)]);
    }
  });

  it('with the flag off a reset wipes the vendor site as before', async () => {
    await setAllow('DTSOLAR', false);
    const tok = `jest-${stamp}-noallow`;
    try {
      await runDemoReset(ds, { token: tok, storageRoot: STORAGE, reseed: async () => undefined, log: () => undefined });
      expect(Number((await q('SELECT COUNT(*) n FROM sites WHERE id = $1', [siteA]))[0].n)).toBe(0);
    } finally {
      await ds.query('DELETE FROM demo_resets WHERE token_hash = $1', [hashToken(tok)]);
      await runSeed(ds); // restores the flag (and the demo data)
    }
  });
});
