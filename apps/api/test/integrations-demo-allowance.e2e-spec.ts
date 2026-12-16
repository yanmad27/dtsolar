import 'reflect-metadata';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { loadEnv } from '../src/config/env';
import { hashToken, runDemoReset, tenantTablesInDeleteOrder } from '../src/database/seeds/demo-reset';
import { runSeed } from '../src/database/seeds/seed';
import { DEMO_CAP_MESSAGE, DEMO_LOCK_MESSAGE } from '../src/modules/integrations/integrations.service';
import { bearer, loginToken } from './helpers';

loadEnv();
const STORAGE = mkdtempSync(join(tmpdir(), 'dt-demo-allow-'));
process.env.STORAGE_ROOT = STORAGE;

let app: INestApplication;
let ds: DataSource;
let http: ReturnType<typeof request>;
let token: string;
let demo2Token: string;
const stamp = Date.now().toString(36);
const q = async (sql: string, p: unknown[] = []) => (await ds.query(sql, p)) as Record<string, string>[];
const setAllow = (code: string, v: number) => ds.query('UPDATE organizations SET allow_real_connections = ? WHERE code = ?', [v, code]);
const mkSite = async (t: string, customerId: string, name: string) => (await http.post('/api/v1/sites').set(bearer(t)).send({ customerId, name, capacityKwp: 50, connectorVendor: 'growatt', simulationProfile: 'output_drop' }).expect(201)).body.id as string;
const bridge = (siteId: string) => ({ siteId, vendor: 'solax', mode: 'bridge', externalPlantId: '12345', config: {}, credentials: {} });

let customerId: string; let siteA: string; let siteB: string; let simSite: string; let connId: string; let demo2Customer: string; let demo2Site: string;
const orgId = async (code: string) => (await q('SELECT id FROM organizations WHERE code = ?', [code]))[0].id;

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
  await setAllow('DTSOLAR', 0);
});

afterAll(async () => {
  await setAllow('DTSOLAR', 1); // the migration's state
  const sites = [siteA, siteB, simSite, demo2Site].filter(Boolean);
  for (const t of await tenantTablesInDeleteOrder(ds)) {
    for (const col of ['site_id', 'customer_id']) await ds.query(`DELETE FROM \`${t}\` WHERE \`${col}\` IN (${[...sites, customerId, demo2Customer].filter(Boolean).map(() => '?').join(',')})`, [...sites, customerId, demo2Customer].filter(Boolean)).catch(() => undefined);
  }
  for (const t of ['sites', 'customers']) await ds.query(`DELETE FROM \`${t}\` WHERE id IN (${[...sites, customerId, demo2Customer].map(() => '?').join(',')})`, [...sites, customerId, demo2Customer]).catch(() => undefined);
  await app.close();
});

describe('migration', () => {
  it('adds allow_real_connections, default 0, and only DTSOLAR is flagged by it', async () => {
    const col = (await q("SELECT COLUMN_DEFAULT d, IS_NULLABLE n FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'organizations' AND COLUMN_NAME = 'allow_real_connections'"))[0];
    expect(col.d).toBe('0');
    expect(col.n).toBe('NO');
    expect((await q("SELECT COUNT(*) n FROM organizations WHERE allow_real_connections = 1 AND code <> 'DTSOLAR'"))[0].n).toBe('0');
  });
});

describe('create gate', () => {
  it('a demo org without the allowance keeps the 409', async () => {
    const r = await http.post('/api/v1/integrations').set(bearer(demo2Token)).send(bridge(demo2Site)).expect(409);
    expect(r.body.message).toContain('tổ chức riêng');
    await http.post('/api/v1/integrations').set(bearer(token)).send(bridge(siteA)).expect(409); // DTSOLAR with the flag at 0
    expect((await http.get('/api/v1/auth/me').set(bearer(token)).expect(200)).body.allowRealConnections).toBe(false);
  });

  it('an allowed demo org may create exactly one connection; a second is refused', async () => {
    await setAllow('DTSOLAR', 1);
    expect((await http.get('/api/v1/auth/me').set(bearer(token)).expect(200)).body.allowRealConnections).toBe(true);
    connId = (await http.post('/api/v1/integrations').set(bearer(token)).send(bridge(siteA)).expect(201)).body.id;
    expect((await q('SELECT telemetry_source t FROM sites WHERE id = ?', [siteA]))[0].t).toBe('vendor');
    const r = await http.post('/api/v1/integrations').set(bearer(token)).send(bridge(siteB)).expect(409);
    expect(r.body.message).toBe(DEMO_CAP_MESSAGE);
    expect((await q('SELECT telemetry_source t FROM sites WHERE id = ?', [siteB]))[0].t).toBe('simulated');
  });
});

describe('lock', () => {
  it('enable/disable, credentials and config are refused with the fixed message; list reports locked', async () => {
    for (const [method, path, body] of [
      ['patch', `/api/v1/integrations/${connId}`, { enabled: false }],
      ['patch', `/api/v1/integrations/${connId}/credentials`, { credentials: {} }],
      ['patch', `/api/v1/integrations/${connId}/config`, { config: {}, externalPlantId: '999' }],
    ] as const) {
      const r = await http[method](path).set(bearer(token)).send(body).expect(409);
      expect(r.body.message).toBe(DEMO_LOCK_MESSAGE);
    }
    expect((await q('SELECT enabled e, external_plant_id p FROM vendor_connections WHERE id = ?', [connId]))[0]).toEqual({ e: 1, p: '12345' });
    const list = (await http.get('/api/v1/integrations').set(bearer(token)).expect(200)).body as { id: string; locked: boolean }[];
    expect(list.find((c) => c.id === connId)?.locked).toBe(true);
  });

  it('sync and solax authorize are not blocked by the lock', async () => {
    for (const path of [`/api/v1/integrations/${connId}/sync`, `/api/v1/integrations/${connId}/solax/authorize`]) {
      const r = await http.post(path).set(bearer(token));
      expect(r.body.message).not.toBe(DEMO_LOCK_MESSAGE); // a bridge connection fails for its own reason (not native), never for the lock
    }
  });

  it('a non-demo org is unaffected (edit endpoints still reach their own rules)', async () => {
    const su = await http.post('/api/v1/auth/signup').send({ organizationName: 'Thử Khóa', organizationCode: `LK${stamp}`.toUpperCase(), fullName: 'Chủ', email: 'o@lock.vn', password: 'matkhau123' }).expect(201);
    const t = su.body.accessToken as string;
    const cid = (await http.post('/api/v1/customers').set(bearer(t)).send({ name: 'K' }).expect(201)).body.id;
    const sid = await mkSite(t, cid, 'S');
    const id = (await http.post('/api/v1/integrations').set(bearer(t)).send(bridge(sid)).expect(201)).body.id;
    await http.patch(`/api/v1/integrations/${id}`).set(bearer(t)).send({ enabled: false }).expect(204);
    expect((await http.get('/api/v1/integrations').set(bearer(t)).expect(200)).body[0].locked).toBe(false);
    const oid = await orgId(`LK${stamp}`.toUpperCase());
    for (const tb of await tenantTablesInDeleteOrder(ds)) await ds.query(`DELETE FROM \`${tb}\` WHERE organization_id = ?`, [oid]);
    await ds.query('DELETE FROM organizations WHERE id = ?', [oid]);
  });
});

describe('simulator and demo reset', () => {
  it('the telemetry endpoint refuses a vendor site', async () => {
    await http.post(`/api/v1/sites/${siteA}/telemetry/simulate`).set(bearer(token)).send({}).expect(409);
  });

  it('a reset + seed keeps the vendor site, connection, device, readings and customer, wipes simulated sites, and the seed stays idempotent', async () => {
    const serial = `POC-${stamp}`.toUpperCase();
    await http.post(`/api/v1/integrations/${connId}/readings`).set(bearer(token)).send({ readings: [{ serial, recordedAt: new Date(Date.now() - 60_000).toISOString(), status: 'online', powerKw: 3.2 }] }).expect(200);
    const org = await orgId('DTSOLAR');
    const count = async (sql: string, p: unknown[]) => Number((await q(sql, p))[0].n);
    const before = {
      readings: await count('SELECT COUNT(*) n FROM vendor_readings WHERE connection_id = ?', [connId]),
      devices: await count('SELECT COUNT(*) n FROM devices WHERE site_id = ?', [siteA]),
    };
    expect(before.readings).toBe(1);
    expect(before.devices).toBe(1);
    const tok = `jest-${stamp}-allow`;
    const lines: string[] = [];
    try {
      const res = await runDemoReset(ds, { token: tok, storageRoot: STORAGE, reseed: runSeed, log: (l) => lines.push(l) });
      expect(res.status).toBe('reset');
      expect(lines.join('\n')).toContain('preserving 1 vendor-mode site');
      // preserved
      expect(await count("SELECT COUNT(*) n FROM sites WHERE id = ? AND telemetry_source = 'vendor' AND deleted_at IS NULL", [siteA])).toBe(1);
      expect(await count('SELECT COUNT(*) n FROM vendor_connections WHERE id = ? AND organization_id = ?', [connId, org])).toBe(1);
      expect(await count('SELECT COUNT(*) n FROM devices WHERE site_id = ? AND serial = ?', [siteA, serial])).toBe(1);
      expect(await count('SELECT COUNT(*) n FROM vendor_readings WHERE connection_id = ?', [connId])).toBe(before.readings);
      expect(await count('SELECT COUNT(*) n FROM customers WHERE id = ?', [customerId])).toBe(1);
      // wiped
      expect(await count('SELECT COUNT(*) n FROM sites WHERE id IN (?, ?)', [siteB, simSite])).toBe(0);
      // the seed wrote no simulated telemetry to the vendor site, and a second seed is a no-op that does not fail
      const tel = async () => count('SELECT COUNT(*) n FROM telemetry_samples WHERE site_id = ?', [siteA]);
      expect(await tel()).toBe(0);
      const sitesBefore = await count('SELECT COUNT(*) n FROM sites WHERE organization_id = ?', [org]);
      await runSeed(ds);
      expect(await count('SELECT COUNT(*) n FROM sites WHERE organization_id = ?', [org])).toBe(sitesBefore);
      expect(await count('SELECT COUNT(*) n FROM customers WHERE id = ?', [customerId])).toBe(1);
      expect(await tel()).toBe(0);
    } finally {
      await ds.query('DELETE FROM demo_resets WHERE token_hash = ?', [hashToken(tok)]);
    }
  });

  it('a demo org WITHOUT the allowance is wiped as before (vendor sites are not preserved)', async () => {
    await setAllow('DTSOLAR', 0);
    const tok = `jest-${stamp}-noallow`;
    try {
      await runDemoReset(ds, { token: tok, storageRoot: STORAGE, reseed: runSeed, log: () => undefined });
      expect(Number((await q('SELECT COUNT(*) n FROM sites WHERE id = ?', [siteA]))[0].n)).toBe(0);
    } finally {
      await ds.query('DELETE FROM demo_resets WHERE token_hash = ?', [hashToken(tok)]);
      await setAllow('DTSOLAR', 1);
    }
  });
});
