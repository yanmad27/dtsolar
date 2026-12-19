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
import { tenantTablesInDeleteOrder } from '../src/database/seeds/demo-reset';
import { runSeed } from '../src/database/seeds/seed';
import { bearer, loginToken } from './helpers';

loadEnv();
process.env.STORAGE_ROOT = mkdtempSync(join(tmpdir(), 'dt-site-card-'));
process.env.INTEGRATIONS_ENCRYPTION_KEY ||= 'a'.repeat(64);

const stamp = Date.now().toString(36);
const CODE = `SC${stamp}`.toUpperCase();
const FAKE = { appId: 'fake-client-id', appSecret: 'fake-secret-000', email: 'fake@example.invalid', password: 'fake-password-000' };
const deye = (siteId: string) => ({ siteId, vendor: 'deye', mode: 'native', externalPlantId: '1234567', config: { region: 'eu', powerKey: 'TotalPower' }, credentials: FAKE });

let app: INestApplication; let ds: DataSource; let http: ReturnType<typeof request>;
let owner: string; let other: string; let viewer: string; let site: string; let connId: string;
const mkSite = async (t: string, name: string) => {
  const cid = (await http.post('/api/v1/customers').set(bearer(t)).send({ name: `Khách ${name}` }).expect(201)).body.id as string;
  return (await http.post('/api/v1/sites').set(bearer(t)).send({ customerId: cid, name, capacityKwp: 50, connectorVendor: 'deye', simulationProfile: 'output_drop' }).expect(201)).body.id as string;
};

beforeAll(async () => {
  const { AppModule } = await import('../src/app.module');
  const { setupApp } = await import('../src/app.setup');
  app = (await Test.createTestingModule({ imports: [AppModule] }).compile()).createNestApplication();
  setupApp(app);
  await app.init();
  await app.listen(0, '127.0.0.1');
  ds = app.get(DataSource);
  http = request(app.getHttpServer());
  await runSeed(ds);
  // A fresh non-demo org (no demo allowance gate) owns the connection; DEMO2 is the foreign org; the DTSOLAR viewer lacks sites:write.
  owner = (await http.post('/api/v1/auth/signup').send({ organizationName: 'Thử Thẻ', organizationCode: CODE, fullName: 'Chủ', email: 'o@card.vn', password: 'matkhau123' }).expect(201)).body.accessToken as string;
  other = await loginToken(app, 'DEMO2', 'admin@demo2.vn');
  viewer = await loginToken(app, 'DTSOLAR', 'viewer@dtsolar.vn');
  site = await mkSite(owner, `Card ${stamp}`);
});

afterAll(async () => {
  const org = (await ds.query('SELECT id FROM organizations WHERE code = $1', [CODE]))[0]?.id;
  expect(org).toBeTruthy();
  for (const t of await tenantTablesInDeleteOrder(ds)) await ds.query(`DELETE FROM ${quoteId(t)} WHERE organization_id = $1`, [org]); // errors surface: no swallowed deletes
  await ds.query('DELETE FROM organizations WHERE id = $1', [org]);
  for (const t of ['sites', 'customers', 'vendor_connections']) expect((await ds.query(`SELECT COUNT(*)::int n FROM ${quoteId(t)} WHERE organization_id = $1`, [org]))[0].n).toBe(0);
  expect((await ds.query('SELECT COUNT(*)::int n FROM organizations WHERE id = $1', [org]))[0].n).toBe(0);
  await app.close();
});

describe('per-site connection card API surface', () => {
  const mine = async () => ((await http.get('/api/v1/integrations').set(bearer(owner)).expect(200)).body as Record<string, unknown>[]).find((c) => c.id === connId)!;

  it('a native connection is created and GET /integrations never returns a secret or credential key', async () => {
    connId = (await http.post('/api/v1/integrations').set(bearer(owner)).send(deye(site)).expect(201)).body.id as string;
    const res = await http.get('/api/v1/integrations').set(bearer(owner)).expect(200);
    const body = JSON.stringify(res.body);
    for (const secret of [FAKE.appSecret, FAKE.password, FAKE.appId, FAKE.email]) expect(body).not.toContain(secret);
    expect(body).not.toMatch(/"(credentials|encryptedCredentials|encrypted_credentials)"/);
    const item = (res.body as Record<string, unknown>[]).find((c) => c.id === connId)!;
    expect(item.hasCredentials).toBe(true);
    console.log('GET /integrations item (fake credentials):', JSON.stringify(item)); // pasted into the PR
  });

  it('another org gets 404 on create for the owner site and on config, credentials, enabled and sync; nothing changes', async () => {
    const before = await mine();
    await http.post('/api/v1/integrations').set(bearer(other)).send(deye(site)).expect(404);
    await http.patch(`/api/v1/integrations/${connId}/config`).set(bearer(other)).send({ externalPlantId: '1', config: { region: 'us' } }).expect(404);
    await http.patch(`/api/v1/integrations/${connId}/credentials`).set(bearer(other)).send({ credentials: FAKE }).expect(404);
    await http.patch(`/api/v1/integrations/${connId}`).set(bearer(other)).send({ enabled: false }).expect(404);
    await http.post(`/api/v1/integrations/${connId}/sync`).set(bearer(other)).expect(404);
    expect((await http.get('/api/v1/integrations').set(bearer(other)).expect(200)).body.some((c: { id: string }) => c.id === connId)).toBe(false);
    expect(await mine()).toEqual(before);
  });

  it('a user without sites:write gets 403 on create, config, credentials, enabled and sync; nothing changes (and can read the list)', async () => {
    const before = await mine();
    await http.post('/api/v1/integrations').set(bearer(viewer)).send(deye(site)).expect(403);
    await http.patch(`/api/v1/integrations/${connId}/config`).set(bearer(viewer)).send({ externalPlantId: '1', config: { region: 'us' } }).expect(403);
    await http.patch(`/api/v1/integrations/${connId}/credentials`).set(bearer(viewer)).send({ credentials: FAKE }).expect(403);
    await http.patch(`/api/v1/integrations/${connId}`).set(bearer(viewer)).send({ enabled: false }).expect(403);
    await http.post(`/api/v1/integrations/${connId}/sync`).set(bearer(viewer)).expect(403);
    await http.get('/api/v1/integrations').set(bearer(viewer)).expect(200);
    expect(await mine()).toEqual(before);
  });

  it('positive control: the owner can patch config and pause (204), no outbound call', async () => {
    await http.patch(`/api/v1/integrations/${connId}/config`).set(bearer(owner)).send({ externalPlantId: '7654321', config: { region: 'us', powerKey: 'TotalPower' } }).expect(204);
    const after = await mine();
    expect(after.externalPlantId).toBe('7654321');
    expect(after.config).toEqual({ region: 'us', powerKey: 'TotalPower' });
    await http.patch(`/api/v1/integrations/${connId}`).set(bearer(owner)).send({ enabled: false }).expect(204); // no job is enqueued, so no vendor host is ever contacted
    expect((await mine()).enabled).toBe(false);
  });
});
