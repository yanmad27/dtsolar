import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { ROLE_PERMISSIONS, RoleCode } from '@dt/shared';
import { AppModule } from '../src/app.module';
import { setupApp } from '../src/app.setup';
import { loadEnv } from '../src/config/env';
import { runSeed } from '../src/database/seeds/seed';
import { CustomersPermissions1796800000001 } from '../src/database/migrations/1796800000001-CustomersPermissions';
import { bearer, loginToken, pinOrgClockAhead } from './helpers';

loadEnv();
let app: INestApplication;
let http: ReturnType<typeof request>;
let owner: string; // fresh org A OWNER
let viewer: string;
let other: string; // fresh org B OWNER
const created: string[] = [];
const uniq = () => `C${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`.toUpperCase();

/** `pinClock`: the summary's newLast7Days/snapshot counts are capped at the org's now, see pinOrgClockAhead (#183). */
async function signup(pinClock = false): Promise<string> {
  const code = uniq(); created.push(code);
  const res = await http.post('/api/v1/auth/signup').send({
    organizationName: 'Công ty KH', organizationCode: code, fullName: 'Chủ', email: 'o@kh.vn', password: 'matkhau123',
  }).expect(201);
  if (pinClock) await pinOrgClockAhead(app.get(DataSource), code);
  return res.body.accessToken as string;
}

beforeAll(async () => {
  process.env.AUTH_THROTTLE_LIMIT = '1000';
  const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
  app = mod.createNestApplication();
  setupApp(app);
  await app.init();
  await app.listen(0, '127.0.0.1'); // #112: loopback-only, see test/env.ts
  await runSeed(app.get(DataSource));
  http = request(app.getHttpServer());
  owner = await signup();
  other = await signup();
  viewer = await loginToken(app, 'DTSOLAR', 'viewer@dtsolar.vn');
});
afterAll(async () => {
  const ds = app.get(DataSource);
  for (const code of created) {
    await ds.query('DELETE FROM customers WHERE organization_id = (SELECT id FROM organizations WHERE code = ?)', [code]).catch(() => undefined);
    await ds.query('DELETE FROM organizations WHERE code = ?', [code]).catch(() => undefined);
  }
  await app.close();
});

const post = (t: string, b: Record<string, unknown>) => http.post('/api/v1/customers').set(bearer(t)).send(b);

describe('customers', () => {
  let id: string;

  it('creates (auto code), reads, patches; ids are decimal strings', async () => {
    const res = await post(owner, { name: '  Công ty ABC Solar ', phone: '0903 123 456', email: 'a@abc.vn', province: 'TP. Hồ Chí Minh', contactName: 'Anh Minh' }).expect(201);
    id = res.body.id;
    expect(id).toMatch(/^\d+$/);
    expect(res.body).toMatchObject({ code: 'KH-0001', name: 'Công ty ABC Solar', type: 'doanh_nghiep', status: 'active', siteCount: 0, capacityMwp: null });
    await http.get(`/api/v1/customers/${id}`).set(bearer(owner)).expect(200);
    const p = await http.patch(`/api/v1/customers/${id}`).set(bearer(owner)).send({ status: 'inactive', email: '', notes: 'ghi chú' }).expect(200);
    expect(p.body).toMatchObject({ status: 'inactive', email: null, notes: 'ghi chú', name: 'Công ty ABC Solar' });
  });

  it('validates input with Vietnamese messages; unknown fields are stripped', async () => {
    const r = await post(owner, { name: '', email: 'x', type: 'bad' }).expect(400);
    expect(JSON.stringify(r.body.details)).toMatch(/Tên khách hàng là bắt buộc/);
    expect(JSON.stringify(r.body.details)).toMatch(/Email không hợp lệ/);
    const ok = await post(owner, { name: 'Strip', organizationId: '1', id: '999' }).expect(201);
    expect(ok.body.id).not.toBe('999');
    for (const bad of [{ type: null }, { status: null }, { code: null }]) await post(owner, { name: 'N', ...bad }).expect(400);
    for (const bad of [{ name: null }, { type: null }, { status: null }, { code: null }]) await http.patch(`/api/v1/customers/${id}`).set(bearer(owner)).send(bad).expect(400);
    await http.get('/api/v1/customers?page=1e100&pageSize=100').set(bearer(owner)).expect(400);
    await http.get('/api/v1/customers?page=100001').set(bearer(owner)).expect(400);
  });

  it('duplicate code per org -> 409, but same code is fine in another org', async () => {
    await post(owner, { name: 'A', code: 'DUP-1' }).expect(201);
    await post(owner, { name: 'B', code: 'DUP-1' }).expect(409);
    await post(other, { name: 'B', code: 'DUP-1' }).expect(201);
    const x = (await post(owner, { name: 'C', code: 'DUP-2' }).expect(201)).body.id;
    await http.patch(`/api/v1/customers/${x}`).set(bearer(owner)).send({ code: 'DUP-1' }).expect(409);
  });

  it('search, filters, pagination and summary', async () => {
    const t = await signup(true);
    for (let i = 1; i <= 12; i++) {
      await post(t, { name: `Khách ${String(i).padStart(2, '0')}`, type: i % 3 === 0 ? 'ho_san_xuat' : 'doanh_nghiep', status: i % 4 === 0 ? 'inactive' : 'active', province: i <= 6 ? 'Long An' : 'Cần Thơ', phone: `09000000${String(i).padStart(2, '0')}` }).expect(201);
    }
    const list = (q: string) => http.get(`/api/v1/customers${q}`).set(bearer(t)).expect(200).then((r) => r.body);
    const p1 = await list('');
    expect(p1).toMatchObject({ total: 12, page: 1, pageSize: 10 });
    expect(p1.items).toHaveLength(10);
    expect((await list('?page=2')).items).toHaveLength(2);
    expect((await list('?pageSize=5&page=3')).items).toHaveLength(2);
    expect((await list('?q=Khách 07')).items.map((c: { name: string }) => c.name)).toEqual(['Khách 07']);
    expect((await list('?q=0900000011')).total).toBe(1);
    expect((await list('?q=KH-0003')).total).toBe(1);
    expect((await list('?q=%25')).total).toBe(0); // LIKE wildcards are escaped
    expect((await list('?status=inactive')).total).toBe(3);
    expect((await list('?type=ho_san_xuat')).total).toBe(4);
    expect((await list('?province=Long An&status=active')).total).toBe(5);
    const s = (await list('?status=inactive')).summary; // summary ignores filters
    expect(s).toMatchObject({ total: 12, enterprise: 8, active: 9, newLast7Days: { total: 12 } });
    await http.get('/api/v1/customers?status=zzz').set(bearer(t)).expect(400);
    await http.get('/api/v1/customers?pageSize=1000').set(bearer(t)).expect(400);
  });

  it('cross-tenant access is 404 on get/patch/delete', async () => {
    await http.get(`/api/v1/customers/${id}`).set(bearer(other)).expect(404);
    await http.patch(`/api/v1/customers/${id}`).set(bearer(other)).send({ name: 'hack' }).expect(404);
    await http.delete(`/api/v1/customers/${id}`).set(bearer(other)).expect(404);
    await http.get(`/api/v1/customers/${id}`).set(bearer(owner)).expect(200);
    await http.get('/api/v1/customers/abc').set(bearer(owner)).expect(404);
    const list = (await http.get('/api/v1/customers').set(bearer(other)).expect(200)).body;
    expect(list.items.map((c: { id: string }) => c.id)).not.toContain(id);
  });

  it('VIEWER can read but not create/patch/delete; unauthenticated is 401', async () => {
    const dtId = (await http.get('/api/v1/customers').set(bearer(viewer)).expect(200)).body.items[0].id;
    await post(viewer, { name: 'Nope' }).expect(403);
    await http.patch(`/api/v1/customers/${dtId}`).set(bearer(viewer)).send({ name: 'x' }).expect(403);
    await http.delete(`/api/v1/customers/${dtId}`).set(bearer(viewer)).expect(403);
    await http.get('/api/v1/customers').expect(401);
  });

  it('soft delete hides the customer everywhere and keeps its code reserved', async () => {
    const c = (await post(owner, { name: 'Sẽ xóa', code: 'DEL-1' }).expect(201)).body.id;
    await http.delete(`/api/v1/customers/${c}`).set(bearer(owner)).expect(204);
    await http.get(`/api/v1/customers/${c}`).set(bearer(owner)).expect(404);
    await http.delete(`/api/v1/customers/${c}`).set(bearer(owner)).expect(404);
    const list = (await http.get('/api/v1/customers?q=DEL-1').set(bearer(owner)).expect(200)).body;
    expect(list.total).toBe(0);
    const row = await app.get(DataSource).query('SELECT deleted_at FROM customers WHERE id = ?', [c]);
    expect(row[0].deleted_at).not.toBeNull();
    await post(owner, { name: 'Lại', code: 'DEL-1' }).expect(409);
  });

  it('DTSOLAR has its 126 seeded customers, idempotently, and the dashboard counts real rows', async () => {
    const t = await loginToken(app, 'DTSOLAR', 'admin@dtsolar.vn');
    const list = (await http.get('/api/v1/customers?pageSize=100').set(bearer(t)).expect(200)).body;
    expect(list.total).toBe(126);
    expect(list.items[0].name).toBe('Công ty CP ABC Solar'); // default sort created_at desc: spec page-1 row 1
    const q = (await http.get('/api/v1/customers?q=Năng Lượng Long An').set(bearer(t)).expect(200)).body;
    expect(q.items.map((c: { name: string }) => c.name)).toContain('Công ty CP Năng Lượng Long An');
    await runSeed(app.get(DataSource));
    expect((await http.get('/api/v1/customers').set(bearer(t)).expect(200)).body.total).toBe(126);
    expect((await http.get('/api/v1/dashboard').set(bearer(t)).expect(200)).body.kpis.customers).toBe(126);
    const d = (await http.get('/api/v1/dashboard').set(bearer(owner)).expect(200)).body;
    expect(d.kpis.customers).toBeGreaterThan(0); // real count for a non-demo org
  });

  it('role-permission migration is idempotent and tracks ROLE_PERMISSIONS', async () => {
    const ds = app.get(DataSource);
    const qr = ds.createQueryRunner();
    const org = (await ds.query('SELECT id FROM organizations WHERE code = ?', [created[0]]))[0].id;
    await ds.query("UPDATE roles SET permissions = JSON_REMOVE(permissions, JSON_UNQUOTE(JSON_SEARCH(permissions, 'one', 'customers:read'))) WHERE organization_id = ? AND code = 'VIEWER'", [org]);
    const mig = new CustomersPermissions1796800000001();
    await mig.up(qr);
    await mig.up(qr); // twice: no duplicates
    for (const role of Object.values(RoleCode)) {
      const [r] = await ds.query('SELECT permissions FROM roles WHERE organization_id = ? AND code = ?', [org, role]);
      const perms: string[] = typeof r.permissions === 'string' ? JSON.parse(r.permissions) : r.permissions;
      expect([...perms].sort()).toEqual([...ROLE_PERMISSIONS[role]].sort());
    }
    await qr.release();
  });
});
