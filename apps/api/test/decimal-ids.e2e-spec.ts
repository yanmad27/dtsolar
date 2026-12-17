import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module';
import { setupApp } from '../src/app.setup';
import { loadEnv } from '../src/config/env';
import { runSeed } from '../src/database/seeds/seed';
import { CredentialVault } from '../src/modules/integrations/credential-vault';
import { bearer, loginToken } from './helpers';

loadEnv();
process.env.INTEGRATIONS_ENCRYPTION_KEY ||= 'a'.repeat(64);
let app: INestApplication;
let token: string;

beforeAll(async () => {
  const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
  app = mod.createNestApplication();
  setupApp(app);
  await app.init();
  await app.listen(0, '127.0.0.1');
  await runSeed(app.get(DataSource));
  token = await loginToken(app, 'DTSOLAR', 'admin@dtsolar.vn');
});
afterAll(async () => { await app?.close(); });

// #368: every request-supplied id must be rejected by the core decimal-id validator (404 for a path id, 400 for a body/query id), never reach PostgreSQL and 500.
const BAD = ['9223372036854775808', '99999999999999999999', '12abc', '-1'];
type Method = 'get' | 'post' | 'patch' | 'delete';
interface Ep { name: string; method: Method; path: string; body?: object; status: 400 | 404 }
const p = (name: string, method: Method, path: string, body?: object): Ep => ({ name, method, path, body, status: 404 });
const q = (name: string, method: Method, path: string, body?: object): Ep => ({ name, method, path, body, status: 400 });

const ticketBody = { title: 'x', priority: 'trung_binh', checklist: [] };
const readings = { readings: [{ serial: 'SN1', recordedAt: '2026-01-01T00:00:00Z', status: 'online' }] };
const OK_ID = '1';
const EPS: Ep[] = [
  // path ids → 404
  p('GET /users/:id', 'get', '/users/{id}'),
  p('GET /customers/:id', 'get', '/customers/{id}'),
  p('PATCH /customers/:id', 'patch', '/customers/{id}', { name: 'x' }),
  p('POST /customers/:id/restore', 'post', '/customers/{id}/restore'),
  p('DELETE /customers/:id', 'delete', '/customers/{id}'),
  p('GET /customers/:id/journey', 'get', '/customers/{id}/journey'),
  p('GET /customers/:id/activities', 'get', '/customers/{id}/activities'),
  p('POST /customers/:id/activities', 'post', '/customers/{id}/activities', { type: 'ghi_chu', title: 'x' }),
  p('PATCH /customers/:id/activities/:aid', 'patch', `/customers/{id}/activities/${OK_ID}`, { title: 'x' }),
  p('PATCH /customers/:cid/activities/:id', 'patch', `/customers/${OK_ID}/activities/{id}`, { title: 'x' }),
  p('DELETE /customers/:id/activities/:aid', 'delete', `/customers/{id}/activities/${OK_ID}`),
  p('DELETE /customers/:cid/activities/:id', 'delete', `/customers/${OK_ID}/activities/{id}`),
  p('POST /customers/:id/stage-transitions', 'post', '/customers/{id}/stage-transitions', { siteIds: [OK_ID], toStage: 'khao_sat' }),
  p('GET /tickets/:id', 'get', '/tickets/{id}'),
  p('PATCH /tickets/:id', 'patch', '/tickets/{id}', ticketBody),
  p('POST /tickets/:id/status', 'post', '/tickets/{id}/status', { status: 'dang_xu_ly' }),
  p('GET /alerts/:id', 'get', '/alerts/{id}'),
  p('PATCH /alerts/:id', 'patch', '/alerts/{id}', { seen: true }),
  p('POST /alerts/:id/analysis', 'post', '/alerts/{id}/analysis'),
  p('GET /alerts/:id/analyses', 'get', '/alerts/{id}/analyses'),
  p('GET /alerts/:id/analyses/:aid', 'get', `/alerts/{id}/analyses/${OK_ID}`),
  p('GET /alerts/:id/analyses/:analysisId', 'get', `/alerts/${OK_ID}/analyses/{id}`),
  p('POST /alerts/:id/seen', 'post', '/alerts/{id}/seen'),
  p('POST /sites/:id/detect', 'post', '/sites/{id}/detect'),
  p('GET /sites/:id', 'get', '/sites/{id}'),
  p('PATCH /sites/:id', 'patch', '/sites/{id}', { name: 'x' }),
  p('DELETE /sites/:id', 'delete', '/sites/{id}'),
  p('POST /sites/:id/publish', 'post', '/sites/{id}/publish'),
  p('GET /sites/:id/stage-history', 'get', '/sites/{id}/stage-history'),
  p('POST /sites/:id/stage-transitions', 'post', '/sites/{id}/stage-transitions', { toStage: 'khao_sat' }),
  p('GET /sites/:id/monitoring', 'get', '/sites/{id}/monitoring?range=day'),
  p('GET /sites/:id/monitoring/summary', 'get', '/sites/{id}/monitoring/summary'),
  p('GET /sites/:id/monitoring/devices', 'get', '/sites/{id}/monitoring/devices'),
  p('GET /sites/:id/events', 'get', '/sites/{id}/events'),
  p('POST /sites/:id/telemetry/simulate', 'post', '/sites/{id}/telemetry/simulate', {}),
  p('GET /sites/:siteId/devices', 'get', '/sites/{id}/devices'),
  p('POST /sites/:siteId/devices', 'post', '/sites/{id}/devices', { type: 'inverter', vendor: 'growatt', serial: 'SN-DEC-1' }),
  p('GET /devices/:id', 'get', '/devices/{id}'),
  p('PATCH /devices/:id', 'patch', '/devices/{id}', { model: 'x' }),
  p('DELETE /devices/:id', 'delete', '/devices/{id}'),
  p('PATCH /integrations/:id', 'patch', '/integrations/{id}', { enabled: false }),
  p('PATCH /integrations/:id/credentials', 'patch', '/integrations/{id}/credentials', { credentials: { a: 'b' } }),
  p('PATCH /integrations/:id/config', 'patch', '/integrations/{id}/config', { config: { a: 'b' }, externalPlantId: 'P1' }),
  p('POST /integrations/:id/sync', 'post', '/integrations/{id}/sync'),
  p('POST /integrations/:id/solax/authorize', 'post', '/integrations/{id}/solax/authorize'),
  p('POST /integrations/:id/readings', 'post', '/integrations/{id}/readings', readings),
  p('GET /support/reports/:id', 'get', '/support/reports/{id}'),
  p('GET /support/reports/:id/status', 'get', '/support/reports/{id}/status'),
  p('GET /files/:id/download', 'get', '/files/{id}/download'),
  p('DELETE /files/:id', 'delete', '/files/{id}'),
  // body / query ids → 400
  q('GET /tickets?siteId', 'get', '/tickets?siteId={id}'),
  q('GET /tickets?assigneeId', 'get', '/tickets?assigneeId={id}'),
  q('POST /tickets siteId', 'post', '/tickets', { ...ticketBody, siteId: '{id}' }),
  q('POST /tickets alertId', 'post', '/tickets', { ...ticketBody, alertId: '{id}' }),
  q('POST /tickets analysisId', 'post', '/tickets', { ...ticketBody, analysisId: '{id}' }),
  q('POST /tickets assigneeId', 'post', '/tickets', { ...ticketBody, assigneeId: '{id}' }),
  q('PATCH /tickets/:id assigneeId', 'patch', `/tickets/${OK_ID}`, { ...ticketBody, assigneeId: '{id}' }),
  q('GET /alerts?siteId', 'get', '/alerts?siteId={id}'),
  q('GET /sites?customerId', 'get', '/sites?customerId={id}'),
  q('POST /sites customerId', 'post', '/sites', { name: 'x', customerId: '{id}', capacityKwp: 10, connectorVendor: 'growatt', status: 'ban_nhap' }),
  q('PATCH /sites/:id customerId', 'patch', `/sites/${OK_ID}`, { customerId: '{id}' }),
  q('POST /customers/:id/activities siteId', 'post', `/customers/${OK_ID}/activities`, { type: 'ghi_chu', title: 'x', siteId: '{id}' }),
  q('PATCH /customers/:id/activities/:aid siteId', 'patch', `/customers/${OK_ID}/activities/${OK_ID}`, { siteId: '{id}' }),
  q('POST /customers/:id/stage-transitions siteIds', 'post', `/customers/${OK_ID}/stage-transitions`, { siteIds: ['{id}'], toStage: 'khao_sat' }),
  q('POST /integrations siteId', 'post', '/integrations', { siteId: '{id}', vendor: 'growatt', mode: 'bridge', externalPlantId: 'P1', config: {}, credentials: {} }),
  q('GET /files?entityId', 'get', '/files?entityType=customer&entityId={id}'),
  q('GET /support/reports?cursor', 'get', '/support/reports?cursor={id}'),
  q('GET /logs?cursor', 'get', '/logs?cursor={id}'),
];
const swap = (v: unknown, id: string): unknown => (typeof v === 'string' ? v.replace('{id}', id) : Array.isArray(v) ? v.map((x) => swap(x, id)) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, swap(x, id)])) : v);

describe('request-supplied ids use the core decimal-id validator (#368)', () => {
  describe.each(EPS.map((e) => [e.name, e] as const))('%s', (_n, e) => {
    it.each(BAD)('id %s → not 500', async (id) => {
      const encoded = id.replace('{id}', id);
      const r = request(app.getHttpServer())[e.method](`/api/v1${e.path.replace('{id}', encoded)}`).set(bearer(token));
      const res = await (e.body ? r.send(swap(e.body, id) as object) : r);
      expect(res.status).toBe(e.status);
    });
  });
  it('POST /files entityId body', async () => {
    for (const id of BAD) {
      await request(app.getHttpServer()).post('/api/v1/files').set(bearer(token)).field('module', 'documents').field('entityType', 'customer').field('entityId', id)
        .attach('file', Buffer.from('x'), { filename: 'x.txt', contentType: 'text/plain' }).expect(400);
    }
  });
});

describe('POST /integrations seals native credentials with the canonical site id (#368)', () => {
  const stamp = Date.now().toString(36);
  const native = (siteId: string) => ({ siteId, vendor: 'solax', mode: 'native', externalPlantId: '12345', config: { region: 'eu' }, credentials: { clientId: 'cid-test', clientSecret: 'secret-test' } });
  // Isolated in a freshly signed-up (non-demo) org so nothing is left in the seeded DTSOLAR org (exact-count specs run later in the same DB).
  let ds: DataSource; let customerId = ''; let siteId = ''; let connId = ''; let orgCode = ''; let otoken = '';
  beforeAll(async () => {
    ds = app.get(DataSource);
    orgCode = `D${stamp}${Math.random().toString(36).slice(2, 5)}`.toUpperCase();
    otoken = (await request(app.getHttpServer()).post('/api/v1/auth/signup').send({ organizationName: 'Công ty ID', organizationCode: orgCode, fullName: 'Chủ', email: 'o@id.vn', password: 'matkhau123' }).expect(201)).body.accessToken as string;
    customerId = (await request(app.getHttpServer()).post('/api/v1/customers').set(bearer(otoken)).send({ name: `Khách ID ${stamp}` }).expect(201)).body.id;
    siteId = (await request(app.getHttpServer()).post('/api/v1/sites').set(bearer(otoken)).send({ customerId, name: `ID ${stamp}`, capacityKwp: 50, connectorVendor: 'growatt', simulationProfile: 'output_drop' }).expect(201)).body.id;
  });
  afterAll(async () => {
    const org = '(SELECT id FROM organizations WHERE code = $1)';
    for (const t of ['vendor_connections', 'sites', 'customers']) await ds.query(`DELETE FROM ${t} WHERE organization_id = ${org}`, [orgCode]).catch(() => undefined);
  });
  it("siteId '0' → 404", async () => {
    const r = await request(app.getHttpServer()).post('/api/v1/integrations').set(bearer(otoken)).send(native('0'));
    expect(r.status).toBe(404);
  });
  it('a zero-padded siteId stores credentials that open with the canonical site id', async () => {
    const r = await request(app.getHttpServer()).post('/api/v1/integrations').set(bearer(otoken)).send(native(`00${siteId}`));
    expect(r.status).toBe(201);
    connId = r.body.id;
    const [row] = (await ds.query('SELECT site_id::text AS "siteId", organization_id::text AS "orgId", encrypted_credentials AS "enc" FROM vendor_connections WHERE id = $1', [connId])) as { siteId: string; orgId: string; enc: string }[];
    expect(row.siteId).toBe(siteId);
    expect(app.get(CredentialVault).open(row.enc, row.orgId, siteId)).toMatchObject({ clientId: 'cid-test', clientSecret: 'secret-test' });
  });
});
