import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module';
import { setupApp } from '../src/app.setup';
import { loadEnv } from '../src/config/env';
import { bearer, loginToken } from './helpers';

loadEnv();
let app: INestApplication;
let http: ReturnType<typeof request>;
let ds: DataSource;
let owner: string;
let other: string;
let viewer: string; // DTSOLAR VIEWER: customers:read only
const orgCodes: string[] = [];
const uniq = () => `R${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`.toUpperCase();

async function signup(): Promise<string> {
  const code = uniq(); orgCodes.push(code);
  const res = await http.post('/api/v1/auth/signup').send({
    organizationName: 'Công ty KR', organizationCode: code, fullName: 'Chủ', email: 'o@kr.vn', password: 'matkhau123',
  }).expect(201);
  return res.body.accessToken as string;
}

beforeAll(async () => {
  process.env.AUTH_THROTTLE_LIMIT = '1000';
  const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
  app = mod.createNestApplication();
  setupApp(app);
  await app.init();
  await app.listen(0, '127.0.0.1'); // #112: loopback-only, see test/env.ts
  ds = app.get(DataSource);
  http = request(app.getHttpServer());
  owner = await signup();
  other = await signup();
  viewer = await loginToken(app, 'DTSOLAR', 'viewer@dtsolar.vn');
});
afterAll(async () => {
  for (const code of orgCodes) {
    const w = '(SELECT id FROM organizations WHERE code = $1)';
    await ds.query(`DELETE FROM sites WHERE organization_id = ${w}`, [code]).catch(() => undefined);
    await ds.query(`DELETE FROM customers WHERE organization_id = ${w}`, [code]).catch(() => undefined);
    await ds.query('DELETE FROM organizations WHERE code = $1', [code]).catch(() => undefined);
  }
  await app.close();
});

const mk = (t: string, b: Record<string, unknown>) => http.post('/api/v1/customers').set(bearer(t)).send(b).expect(201).then((r) => r.body.id as string);
const del = (t: string, id: string) => http.delete(`/api/v1/customers/${id}`).set(bearer(t)).expect(204);
const restore = (t: string, id: string) => http.post(`/api/v1/customers/${id}/restore`).set(bearer(t));
const list = (t: string, qs = '') => http.get(`/api/v1/customers${qs}`).set(bearer(t));
const codes = (r: { body: { items: { code: string }[] } }) => r.body.items.map((c) => c.code);

describe('customers restore (#21)', () => {
  it('restores a soft-deleted customer: 200, back in the list/get, out of the deleted listing, updatedBy set', async () => {
    const id = await mk(owner, { name: 'Khôi phục A', code: 'RS-A' });
    await del(owner, id);
    expect(codes(await list(owner, '?q=RS-A').expect(200))).toEqual([]);
    const bin = await list(owner, '?deleted=true&q=RS-A').expect(200);
    expect(codes(bin)).toEqual(['RS-A']);
    expect(bin.body.items[0].deletedAt).toEqual(expect.any(String));
    expect(bin.body.total).toBe(1);

    const res = await restore(owner, id).expect(200);
    expect(res.body).toMatchObject({ id, code: 'RS-A', name: 'Khôi phục A' });
    expect(res.body.deletedAt).toBeUndefined();
    expect(codes(await list(owner, '?q=RS-A').expect(200))).toEqual(['RS-A']);
    expect(codes(await list(owner, '?deleted=true&q=RS-A').expect(200))).toEqual([]);
    await http.get(`/api/v1/customers/${id}`).set(bearer(owner)).expect(200);
    const [row] = await ds.query('SELECT deleted_at, updated_by FROM customers WHERE id = $1', [id]);
    expect(row.deleted_at).toBeNull();
    expect(row.updated_by).not.toBeNull();
    await post409Code(owner); // the code was never released, so it stays taken after restore too
  });

  const post409Code = async (t: string) => { await http.post('/api/v1/customers').set(bearer(t)).send({ name: 'Trùng', code: 'RS-A' }).expect(409); };

  it('a deleted customer keeps its code reserved, so restore cannot collide', async () => {
    const id = await mk(owner, { name: 'Khôi phục B', code: 'RS-B' });
    await del(owner, id);
    await http.post('/api/v1/customers').set(bearer(owner)).send({ name: 'Mượn mã', code: 'RS-B' }).expect(409);
    await restore(owner, id).expect(200);
  });

  it('a customer that is not deleted → 409', async () => {
    const id = await mk(owner, { name: 'Chưa xóa', code: 'RS-C' });
    const res = await restore(owner, id).expect(409);
    expect(res.body).toMatchObject({ statusCode: 409, message: 'Khách hàng chưa bị xóa' });
    await del(owner, id);
    await restore(owner, id).expect(200);
    await restore(owner, id).expect(409); // second restore
  });

  it('missing / malformed id → 404', async () => {
    await restore(owner, '999999999999').expect(404);
    await restore(owner, 'abc').expect(404);
  });

  it('another org cannot restore (404, row untouched) or see the deleted listing of this org', async () => {
    const id = await mk(owner, { name: 'Của tổ chức A', code: 'RS-D' });
    await del(owner, id);
    await restore(other, id).expect(404);
    const [row] = await ds.query('SELECT deleted_at FROM customers WHERE id = $1', [id]);
    expect(row.deleted_at).not.toBeNull();
    expect(codes(await list(other, '?deleted=true').expect(200))).not.toContain('RS-D');
    await restore(owner, id).expect(200);
  });

  it('VIEWER (customers:read only) gets 403 on restore and on deleted=true; still reads the normal list', async () => {
    await restore(viewer, '1').expect(403);
    await list(viewer, '?deleted=true').expect(403);
    await list(viewer, '?deleted=false').expect(200);
    await list(viewer).expect(200);
    await http.post('/api/v1/customers/1/restore').expect(401);
  });

  it('deleted=<junk> → 400', async () => {
    await list(owner, '?deleted=maybe').expect(400);
  });

  it('restores only the customer row: a site deleted earlier stays deleted', async () => {
    const id = await mk(owner, { name: 'Có công trình', code: 'RS-E' });
    const site = (await http.post('/api/v1/sites').set(bearer(owner))
      .send({ customerId: id, name: 'Site đã xóa', capacityKwp: 100, connectorVendor: 'huawei_fusionsolar' }).expect(201)).body.id as string;
    await http.delete(`/api/v1/customers/${id}`).set(bearer(owner)).expect(409); // live site blocks delete
    await http.delete(`/api/v1/sites/${site}`).set(bearer(owner)).expect(204);
    await del(owner, id);
    await restore(owner, id).expect(200);
    const detail = (await http.get(`/api/v1/customers/${id}`).set(bearer(owner)).expect(200)).body;
    expect(detail.sites.total).toBe(0);
    await http.get(`/api/v1/sites/${site}`).set(bearer(owner)).expect(404);
  });

  it('deleted listing honours sort and does not leak live customers', async () => {
    const a = await mk(owner, { name: 'Zeta bin', code: 'RS-F1' });
    const b = await mk(owner, { name: 'Alpha bin', code: 'RS-F2' });
    await mk(owner, { name: 'Sống', code: 'RS-F3' });
    await del(owner, a); await del(owner, b);
    const r = await list(owner, '?deleted=true&q=bin&sort=name:asc').expect(200);
    expect(codes(r)).toEqual(['RS-F2', 'RS-F1']);
    expect(codes(await list(owner, '?deleted=true&q=Sống').expect(200))).toEqual([]);
  });
});
