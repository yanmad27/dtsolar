import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { ROLE_PERMISSIONS, RoleCode } from '@dt/shared';
import { AppModule } from '../src/app.module';
import { setupApp } from '../src/app.setup';
import { loadEnv } from '../src/config/env';
import { FileLinkRegistry } from '../src/core/file-links';
import { runSeed } from '../src/database/seeds/seed';
import { SitesPermissions1796800040992 } from '../src/database/migrations/1796800040992-SitesPermissions';
import { bearer, loginToken } from './helpers';

loadEnv();
let app: INestApplication;
let http: ReturnType<typeof request>;
let owner: string; // fresh org A OWNER
let other: string; // fresh org B OWNER
let viewer: string; // DTSOLAR VIEWER
let dtAdmin: string;
let cust: string; // org A customer
let foreignCust: string; // org B customer
const created: string[] = [];
const uniq = () => `S${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`.toUpperCase();
const serial = () => `SN-${Math.random().toString(36).slice(2, 10)}`.toUpperCase();

async function signup(): Promise<string> {
  const code = uniq(); created.push(code);
  const res = await http.post('/api/v1/auth/signup').send({
    organizationName: 'Công ty CT', organizationCode: code, fullName: 'Chủ', email: 'o@ct.vn', password: 'matkhau123',
  }).expect(201);
  return res.body.accessToken as string;
}
const mkCustomer = async (t: string) => (await http.post('/api/v1/customers').set(bearer(t)).send({ name: 'KH site' }).expect(201)).body.id as string;
const postSite = (t: string, b: Record<string, unknown>) => http.post('/api/v1/sites').set(bearer(t)).send(b);
const site = (extra: Record<string, unknown> = {}) => ({ customerId: cust, name: 'Nhà máy A', capacityKwp: 1200.5, ...extra });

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
  cust = await mkCustomer(owner);
  foreignCust = await mkCustomer(other);
  viewer = await loginToken(app, 'DTSOLAR', 'viewer@dtsolar.vn');
  dtAdmin = await loginToken(app, 'DTSOLAR', 'admin@dtsolar.vn');
});
afterAll(async () => {
  const ds = app.get(DataSource);
  for (const code of created) {
    const org = '(SELECT id FROM organizations WHERE code = ?)';
    for (const t of ['devices', 'sites', 'customers']) await ds.query(`DELETE FROM ${t} WHERE organization_id = ${org}`, [code]).catch(() => undefined);
    await ds.query('DELETE FROM organizations WHERE code = ?', [code]).catch(() => undefined);
  }
  await app.close();
});

describe('sites CRUD', () => {
  let id: string;
  it('creates with mixed-vendor devices in one call, reads detail, patches', async () => {
    const res = await postSite(owner, site({
      slug: 'nha-may-a', code: 'CT-A', province: 'Long An', latitude: 10.69, longitude: 106.24, commissioningDate: '2025-06-01',
      connectorVendor: 'huawei_fusionsolar', connectorConfig: { stationCode: 'NE=1' },
      devices: [
        { type: 'inverter', vendor: 'huawei_fusionsolar', model: 'SUN2000', serial: 'A-INV-1', ratedKw: 100 },
        { type: 'inverter', vendor: 'growatt', serial: 'A-INV-2', status: 'warning' },
        { type: 'datalogger', vendor: 'deye', serial: 'A-DL-1' },
      ],
    })).expect(201);
    id = res.body.id;
    expect(id).toMatch(/^\d+$/);
    expect(res.body).toMatchObject({ slug: 'nha-may-a', capacityKwp: 1200.5, lifecycleStage: 'van_hanh', status: 'dang_hoat_dong', deviceCount: 3, customer: { id: cust } });
    expect(res.body.devices.map((d: { vendor: string }) => d.vendor).sort()).toEqual(['deye', 'growatt', 'huawei_fusionsolar']);
    expect(res.body.devices.every((d: { siteId: string }) => d.siteId === id)).toBe(true);
    const row = (await app.get(DataSource).query('SELECT created_by, organization_id FROM sites WHERE id = ?', [id]))[0];
    expect(row.created_by).not.toBeNull();
    const p = await http.patch(`/api/v1/sites/${id}`).set(bearer(owner)).send({ status: 'su_co', address: 'Số 1', commissioningDate: '', capacityKwp: 2000 }).expect(200);
    expect(p.body).toMatchObject({ status: 'su_co', address: 'Số 1', commissioningDate: null, capacityKwp: 2000, name: 'Nhà máy A' });
  });

  it('exposes every device vendor (#153): list, detail, monitoring devices', async () => {
    const expected = ['deye', 'growatt', 'huawei_fusionsolar'];
    const list = await http.get('/api/v1/sites').query({ q: 'nha-may-a' }).set(bearer(owner)).expect(200);
    expect(list.body.items.find((x: { id: string }) => x.id === id).vendors).toEqual(expected);
    const det = await http.get(`/api/v1/sites/${id}`).set(bearer(owner)).expect(200);
    expect(det.body.vendors).toEqual(expected);
    const devs = await http.get(`/api/v1/sites/${id}/monitoring/devices`).set(bearer(owner)).expect(200);
    expect(devs.body.items.map((d: { vendor: string }) => d.vendor).sort()).toEqual(['growatt', 'huawei_fusionsolar']); // inverters only
    const noDev = await postSite(owner, site({ slug: 'no-dev-vendor', connectorVendor: 'sungrow' })).expect(201);
    expect(noDev.body.vendors).toEqual(['sungrow']); // no devices: falls back to the connector vendor
  });

  it('generates a slug from the name and de-duplicates it', async () => {
    const a = await postSite(owner, site({ name: 'NM ĐMT Đà Nẵng' })).expect(201);
    const b = await postSite(owner, site({ name: 'NM ĐMT Đà Nẵng' })).expect(201);
    expect(a.body.slug).toBe('nm-dmt-da-nang');
    expect(b.body.slug).toBe('nm-dmt-da-nang-2');
  });

  it('validates input; unknown/protected fields are stripped; null on required columns is 400', async () => {
    const r = await postSite(owner, { customerId: 'abc', name: '', capacityKwp: -1, status: 'x', lifecycleStage: 'y', connectorVendor: 'abb' }).expect(400);
    const msg = JSON.stringify(r.body.details);
    for (const m of ['Mã khách hàng không hợp lệ', 'Tên công trình là bắt buộc', 'Công suất không hợp lệ', 'Trạng thái công trình không hợp lệ', 'Giai đoạn vòng đời không hợp lệ', 'Nhà cung cấp không hợp lệ']) expect(msg).toContain(m);
    await postSite(owner, site({ capacityKwp: undefined })).expect(400);
    await postSite(owner, site({ latitude: 91 })).expect(400);
    await postSite(owner, site({ commissioningDate: 'hôm qua' })).expect(400);
    await postSite(owner, site({ slug: 'Bad Slug' })).expect(400);
    await postSite(owner, site({ devices: [{ type: 'toaster', vendor: 'deye', serial: 'X1' }] })).expect(400);
    await postSite(owner, site({ devices: [{ type: 'meter', vendor: 'deye', serial: '' }] })).expect(400);
    const ok = await postSite(owner, site({ name: 'Strip', organizationId: '1', id: '999' })).expect(201);
    expect(ok.body.id).not.toBe('999');
    for (const bad of [{ name: null }, { customerId: null }, { slug: null }, { capacityKwp: null }, { status: null }, { lifecycleStage: null }]) {
      await http.patch(`/api/v1/sites/${id}`).set(bearer(owner)).send(bad).expect(400);
    }
    await http.get('/api/v1/sites?page=1e100&pageSize=100').set(bearer(owner)).expect(400);
    await http.get('/api/v1/sites?page=100001').set(bearer(owner)).expect(400);
    await http.get('/api/v1/sites?pageSize=1000').set(bearer(owner)).expect(400);
    await http.get('/api/v1/sites?status=zzz').set(bearer(owner)).expect(400);
  });

  it('connector_config rejects secret-looking keys and non-scalar values (400)', async () => {
    for (const k of ['password', 'apiToken', 'client_secret', 'accessKey', 'PASSWD', 'apikey', 'раssword', 'pass\u200Bword', 'a'.repeat(65), 'psId\u0000', 'ｐｓＩｄ']) {
      await postSite(owner, site({ connectorVendor: 'sungrow', connectorConfig: { [k]: 'x' } })).expect(400);
      await http.patch(`/api/v1/sites/${id}`).set(bearer(owner)).send({ connectorConfig: { psId: '1', [k]: 'x' } }).expect(400);
    }
    await postSite(owner, site({ connectorVendor: 'sungrow', connectorConfig: { unknownField: 'x' } })).expect(400); // not declared by the connector
    await postSite(owner, site({ connectorVendor: 'sungrow', connectorConfig: { stationCode: 'x' } })).expect(400); // another vendor's field
    await postSite(owner, site({ connectorConfig: { psId: '1' } })).expect(400); // config without a vendor
    await http.patch(`/api/v1/sites/${id}`).set(bearer(owner)).send({ connectorVendor: 'deye' }).expect(400); // existing config no longer fits the new vendor
    await postSite(owner, site({ connectorVendor: 'sungrow', connectorConfig: { psId: { a: 1 } } })).expect(400);
    await postSite(owner, site({ connectorConfig: { nested: { a: 1 } } })).expect(400);
    await postSite(owner, site({ connectorConfig: 'x' })).expect(400);
    await postSite(owner, site({ connectorConfig: [] })).expect(400);
    const ok = await http.patch(`/api/v1/sites/${id}`).set(bearer(owner)).send({ connectorConfig: { psId: 'PS-2' }, connectorVendor: 'sungrow' }).expect(200);
    expect(ok.body).toMatchObject({ connectorVendor: 'sungrow', connectorConfig: { psId: 'PS-2' } });
    const cleared = await http.patch(`/api/v1/sites/${id}`).set(bearer(owner)).send({ connectorConfig: null, connectorVendor: null }).expect(200);
    expect(cleared.body).toMatchObject({ connectorVendor: null, connectorConfig: null });
  });

  it('duplicate slug/code -> 409 per org (fine in another org); duplicate serial -> 409', async () => {
    await postSite(owner, site({ slug: 'dup-1', code: 'DUP-C' })).expect(201);
    await postSite(owner, site({ slug: 'dup-1' })).expect(409);
    await postSite(owner, site({ slug: 'dup-2', code: 'DUP-C' })).expect(409);
    await postSite(other, site({ customerId: foreignCust, slug: 'dup-1', code: 'DUP-C' })).expect(201);
    const x = (await postSite(owner, site({ slug: 'dup-3' })).expect(201)).body.id;
    await http.patch(`/api/v1/sites/${x}`).set(bearer(owner)).send({ slug: 'dup-1' }).expect(409);
    const sn = serial();
    await http.post(`/api/v1/sites/${x}/devices`).set(bearer(owner)).send({ type: 'meter', vendor: 'deye', serial: sn }).expect(201);
    await http.post(`/api/v1/sites/${x}/devices`).set(bearer(owner)).send({ type: 'meter', vendor: 'deye', serial: sn }).expect(409);
    await http.post(`/api/v1/sites/${x}/devices`).set(bearer(other)).send({ type: 'meter', vendor: 'deye', serial: sn }).expect(404); // not their site
  });

  it('create is transactional: a duplicate serial in the body or in the DB rolls the whole site back', async () => {
    const ds = app.get(DataSource);
    const count = async () => Number((await ds.query('SELECT COUNT(*) n FROM sites WHERE slug = ?', ['tx-site']))[0].n);
    const dup = serial();
    await postSite(owner, site({ slug: 'tx-seed', devices: [{ type: 'inverter', vendor: 'deye', serial: dup }] })).expect(201);
    // bad device is the second one: the site and the first device must not survive
    const first = serial();
    await postSite(owner, site({ slug: 'tx-site', devices: [{ type: 'inverter', vendor: 'growatt', serial: first }, { type: 'inverter', vendor: 'deye', serial: dup }] })).expect(409);
    expect(await count()).toBe(0);
    expect((await ds.query('SELECT COUNT(*) n FROM devices WHERE serial = ?', [first]))[0].n).toBe('0');
    await postSite(owner, site({ slug: 'tx-site', devices: [{ type: 'inverter', vendor: 'growatt', serial: first }, { type: 'inverter', vendor: 'deye', serial: first }] })).expect(409); // repeated inside the request
    expect(await count()).toBe(0);
    // the same body now works (nothing was left half-created)
    await postSite(owner, site({ slug: 'tx-site', devices: [{ type: 'inverter', vendor: 'growatt', serial: first }] })).expect(201);
  });

  it('search, filters, pagination and KPI summary', async () => {
    const t = await signup();
    const c1 = await mkCustomer(t);
    const c2 = await mkCustomer(t);
    for (let i = 1; i <= 12; i++) {
      await postSite(t, {
        customerId: i <= 8 ? c1 : c2, name: `Công trình ${String(i).padStart(2, '0')}`, capacityKwp: 100 * i, province: i <= 6 ? 'Long An' : 'Cần Thơ',
        status: i % 4 === 0 ? 'su_co' : i % 3 === 0 ? 'giam_hieu_suat' : 'dang_hoat_dong', lifecycleStage: i > 10 ? 'lap_dat' : 'van_hanh',
        connectorVendor: i % 2 ? 'deye' : 'sungrow', devices: i === 1 ? [{ type: 'inverter', vendor: 'deye', serial: serial() }] : undefined,
      }).expect(201);
    }
    const list = (q: string) => http.get(`/api/v1/sites${q}`).set(bearer(t)).expect(200).then((r) => r.body);
    const p1 = await list('');
    expect(p1).toMatchObject({ total: 12, page: 1, pageSize: 10 });
    expect(p1.items).toHaveLength(10);
    expect(p1.items[0]).toMatchObject({ name: 'Công trình 01', customerName: 'KH site', deviceCount: 1 });
    expect((await list('?page=2')).items).toHaveLength(2);
    expect((await list('?q=Công trình 07')).items.map((s: { name: string }) => s.name)).toEqual(['Công trình 07']);
    expect((await list('?q=%25')).total).toBe(0); // LIKE wildcards are escaped
    expect((await list('?status=su_co')).total).toBe(3);
    expect((await list('?lifecycleStage=lap_dat')).total).toBe(2);
    expect((await list('?connectorVendor=deye')).total).toBe(6);
    expect((await list(`?customerId=${c2}`)).total).toBe(4);
    expect((await list('?province=Long An&status=dang_hoat_dong')).total).toBe(3);
    expect((await list('?sort=capacityKwp&order=desc')).items[0].name).toBe('Công trình 12');
    const s = (await list('?status=su_co')).summary; // summary ignores filters
    expect(s).toMatchObject({ total: 12, capacityMwp: 7.8, deviceCount: 1, byStatus: { su_co: 3, giam_hieu_suat: 3, dang_hoat_dong: 6, ngung_hoat_dong: 0 } });
    // customers list reports real site count/capacity from sites
    const cl = (await http.get('/api/v1/customers').set(bearer(t)).expect(200)).body.items as { id: string; siteCount: number; capacityMwp: number | null }[];
    expect(cl.find((c) => c.id === c1)).toMatchObject({ siteCount: 8, capacityMwp: 3.6 });
    expect(cl.find((c) => c.id === c2)).toMatchObject({ siteCount: 4, capacityMwp: 4.2 });
    expect((await http.get(`/api/v1/customers/${c1}`).set(bearer(t)).expect(200)).body).toMatchObject({ siteCount: 8, capacityMwp: 3.6 });
    const d = (await http.get('/api/v1/dashboard').set(bearer(t)).expect(200)).body;
    expect(d.kpis).toMatchObject({ customers: 2, plants: 12, capacityMwp: 7.8 });
    expect(d.plantStatus).toEqual({ hoat_dong: 6, giam_hieu_suat: 3, su_co: 3 });
    expect(d.aiSuggestion).toBeNull();
  });

  it('every cross-entity id is verified: foreign customerId/siteId -> 404', async () => {
    await postSite(owner, site({ customerId: foreignCust })).expect(404);
    await postSite(owner, site({ customerId: '99999999' })).expect(404);
    await http.patch(`/api/v1/sites/${id}`).set(bearer(owner)).send({ customerId: foreignCust }).expect(404);
    const mine = (await postSite(owner, site({ slug: 'xt-1' })).expect(201)).body.id;
    expect((await http.get(`/api/v1/sites/${mine}`).set(bearer(owner)).expect(200)).body.customer.id).toBe(cust);
    // reading/writing a device of another org's site
    const foreignSite = (await postSite(other, site({ customerId: foreignCust, slug: 'xt-f', devices: [{ type: 'meter', vendor: 'deye', serial: serial() }] })).expect(201)).body;
    await http.get(`/api/v1/sites/${foreignSite.id}/devices`).set(bearer(owner)).expect(404);
    await http.post(`/api/v1/sites/${foreignSite.id}/devices`).set(bearer(owner)).send({ type: 'meter', vendor: 'deye', serial: serial() }).expect(404);
    const fd = foreignSite.devices[0].id;
    await http.get(`/api/v1/devices/${fd}`).set(bearer(owner)).expect(404);
    await http.patch(`/api/v1/devices/${fd}`).set(bearer(owner)).send({ status: 'offline' }).expect(404);
    await http.delete(`/api/v1/devices/${fd}`).set(bearer(owner)).expect(404);
    await http.get(`/api/v1/devices/${fd}`).set(bearer(other)).expect(200);
  });

  it('cross-tenant get/patch/delete of a site is 404 and the list never leaks', async () => {
    await http.get(`/api/v1/sites/${id}`).set(bearer(other)).expect(404);
    await http.patch(`/api/v1/sites/${id}`).set(bearer(other)).send({ name: 'hack' }).expect(404);
    await http.delete(`/api/v1/sites/${id}`).set(bearer(other)).expect(404);
    await http.get('/api/v1/sites/abc').set(bearer(owner)).expect(404);
    await http.get(`/api/v1/sites/${id}`).set(bearer(owner)).expect(200);
    const list = (await http.get('/api/v1/sites?pageSize=100').set(bearer(other)).expect(200)).body;
    expect(list.items.map((s: { id: string }) => s.id)).not.toContain(id);
    await http.get(`/api/v1/sites?customerId=${cust}`).set(bearer(other)).expect(200).then((r) => expect(r.body.total).toBe(0));
  });

  it('VIEWER can read but not write; TECHNICIAN reads; unauthenticated is 401', async () => {
    const dtSite = (await http.get('/api/v1/sites?q=long-an-1').set(bearer(viewer)).expect(200)).body.items[0]; // a named site (filler sites have no devices)
    await http.get(`/api/v1/sites/${dtSite.id}`).set(bearer(viewer)).expect(200);
    await http.get(`/api/v1/sites/${dtSite.id}/devices`).set(bearer(viewer)).expect(200);
    await http.get('/api/v1/connectors').set(bearer(viewer)).expect(200);
    await postSite(viewer, site()).expect(403);
    await http.patch(`/api/v1/sites/${dtSite.id}`).set(bearer(viewer)).send({ name: 'x' }).expect(403);
    await http.delete(`/api/v1/sites/${dtSite.id}`).set(bearer(viewer)).expect(403);
    await http.post(`/api/v1/sites/${dtSite.id}/devices`).set(bearer(viewer)).send({ type: 'meter', vendor: 'deye', serial: serial() }).expect(403);
    const dev = (await http.get(`/api/v1/sites/${dtSite.id}/devices`).set(bearer(viewer)).expect(200)).body[0];
    await http.patch(`/api/v1/devices/${dev.id}`).set(bearer(viewer)).send({ status: 'offline' }).expect(403);
    await http.delete(`/api/v1/devices/${dev.id}`).set(bearer(viewer)).expect(403);
    await http.post('/api/v1/connectors/test').set(bearer(viewer)).send({ vendor: 'deye', config: { stationId: '1' } }).expect(403);
    const tech = await loginToken(app, 'DTSOLAR', 'tech@dtsolar.vn');
    await http.get('/api/v1/sites').set(bearer(tech)).expect(200);
    await postSite(tech, site()).expect(403);
    await http.get('/api/v1/sites').expect(401);
    await http.get('/api/v1/devices/1').expect(401);
    await http.get('/api/v1/connectors').expect(401);
  });

  it('soft delete hides the site and its devices, keeps slug and serial reserved', async () => {
    const sn = serial();
    const s = (await postSite(owner, site({ slug: 'del-1', devices: [{ type: 'meter', vendor: 'deye', serial: sn }] })).expect(201)).body;
    await http.delete(`/api/v1/sites/${s.id}`).set(bearer(owner)).expect(204);
    await http.get(`/api/v1/sites/${s.id}`).set(bearer(owner)).expect(404);
    await http.get(`/api/v1/devices/${s.devices[0].id}`).set(bearer(owner)).expect(404);
    await http.get(`/api/v1/sites/${s.id}/devices`).set(bearer(owner)).expect(404);
    await http.delete(`/api/v1/sites/${s.id}`).set(bearer(owner)).expect(404);
    expect((await http.get('/api/v1/sites?q=del-1').set(bearer(owner)).expect(200)).body.total).toBe(0);
    expect((await app.get(DataSource).query('SELECT deleted_at FROM sites WHERE id = ?', [s.id]))[0].deleted_at).not.toBeNull();
    await postSite(owner, site({ slug: 'del-1' })).expect(409);
    const other2 = (await postSite(owner, site({ slug: 'del-2' })).expect(201)).body.id;
    await http.post(`/api/v1/sites/${other2}/devices`).set(bearer(owner)).send({ type: 'meter', vendor: 'deye', serial: sn }).expect(409);
  });
});

describe('devices', () => {
  it('CRUD under a site; decimal ids; validation', async () => {
    const sid = (await postSite(owner, site({ slug: 'dev-1' })).expect(201)).body.id;
    const url = `/api/v1/sites/${sid}/devices`;
    const d = (await http.post(url).set(bearer(owner)).send({ type: 'inverter', vendor: 'sungrow', model: 'SG110CX', serial: ' SG-1 ', ratedKw: 110 }).expect(201)).body;
    expect(d).toMatchObject({ siteId: sid, serial: 'SG-1', ratedKw: 110, status: 'online', type: 'inverter' });
    expect(d.id).toMatch(/^\d+$/);
    expect((await http.get(url).set(bearer(owner)).expect(200)).body).toHaveLength(1);
    const p = await http.patch(`/api/v1/devices/${d.id}`).set(bearer(owner)).send({ status: 'offline', model: '', ratedKw: null }).expect(200);
    expect(p.body).toMatchObject({ status: 'offline', model: null, ratedKw: null, serial: 'SG-1' });
    for (const bad of [{ type: null }, { vendor: null }, { status: null }, { serial: null }, { vendor: 'abb' }, { status: 'x' }, { ratedKw: -1 }]) {
      await http.patch(`/api/v1/devices/${d.id}`).set(bearer(owner)).send(bad).expect(400);
    }
    await http.post(url).set(bearer(owner)).send({ type: 'inverter', vendor: 'abb', serial: 'Z' }).expect(400);
    await http.post(url).set(bearer(owner)).send({ type: 'inverter', vendor: 'deye' }).expect(400);
    await http.post('/api/v1/sites/abc/devices').set(bearer(owner)).send({ type: 'meter', vendor: 'deye', serial: 'Q' }).expect(404);
    await http.patch(`/api/v1/devices/${d.id}`).set(bearer(owner)).send({ siteId: '1' }).expect(200); // siteId is not patchable (stripped)
    expect((await http.get(`/api/v1/devices/${d.id}`).set(bearer(owner)).expect(200)).body.siteId).toBe(sid);
    await http.delete(`/api/v1/devices/${d.id}`).set(bearer(owner)).expect(204);
    await http.get(`/api/v1/devices/${d.id}`).set(bearer(owner)).expect(404);
  });
});

describe('connectors', () => {
  it('lists eight catalog vendors and tests simulated connections deterministically', async () => {
    const list = (await http.get('/api/v1/connectors').set(bearer(owner)).expect(200)).body;
    expect(list.map((c: { vendor: string }) => c.vendor).sort()).toEqual(['deye', 'goodwe', 'growatt', 'huawei_fusionsolar', 'luxpower', 'solax', 'solis', 'sungrow']);
    expect(list[0].capabilities).toEqual({ testConnection: true, fetchTelemetry: false });
    const t = (cfg: Record<string, unknown>, vendor = 'huawei_fusionsolar') => http.post('/api/v1/connectors/test').set(bearer(owner)).send({ vendor, config: cfg });
    const a = (await t({ stationCode: 'NE=1' }).expect(200)).body;
    const b = (await t({ stationCode: 'NE=1' }).expect(200)).body;
    expect(a).toEqual(b);
    expect(a).toMatchObject({ vendor: 'huawei_fusionsolar', ok: true, simulated: true });
    expect((await t({ stationCode: 'FAIL-1' }).expect(200)).body.ok).toBe(false);
    expect((await t({}).expect(200)).body).toMatchObject({ ok: false, message: expect.stringContaining('Thiếu cấu hình') });
    expect((await t({ psId: '9' }, 'sungrow').expect(200)).body.ok).toBe(true);
    await t({ stationCode: 'x', password: 'p' }).expect(400);
    await t({ stationCode: 'x', 'API-Token': 'p' }).expect(400);
    await t({ stationCode: 'x', region: 'ap' }).expect(200); // a declared field is fine
    await t({ unknown: 'x' }).expect(400);
    await t({ 'раssword': 'p' }).expect(400);
    await t({ ['stationCode\u200B']: 'p' }).expect(400);
    await t({ ['k'.repeat(65)]: 'p' }).expect(400);
    await http.post('/api/v1/connectors/test').set(bearer(owner)).send({ vendor: 'abb', config: {} }).expect(400);
    await http.post('/api/v1/connectors/test').set(bearer(owner)).send({ vendor: 'deye' }).expect(400);
  });
});

describe('DTSOLAR seed, cutover and permissions', () => {
  it('capacity totals use exact DECIMAL arithmetic: fractional capacities in DIFFERENT statuses (fails on JS float addition)', async () => {
    const t = await signup();
    const c = await mkCustomer(t);
    // exact sum 5955,00 kWp = 5,955 MWp -> 5,96 (half up). Adding the per-status JS floats gives 5954.999999999999 -> 5,95.
    const caps: [number, string][] = [[230.23, 'dang_hoat_dong'], [4511.45, 'giam_hieu_suat'], [1213.32, 'su_co']];
    expect(caps.reduce((n, [k]) => n + k, 0)).toBeLessThan(5955); // the float trap this test guards against
    for (const [capacityKwp, status] of caps) await postSite(t, { customerId: c, name: `Thập phân ${capacityKwp}`, capacityKwp, status }).expect(201);
    const list = (await http.get('/api/v1/sites').set(bearer(t)).expect(200)).body;
    expect(list.summary).toMatchObject({ total: 3, capacityMwp: 5.96, byStatus: { dang_hoat_dong: 1, giam_hieu_suat: 1, su_co: 1 } });
    expect((await http.get('/api/v1/dashboard').set(bearer(t)).expect(200)).body.kpis.capacityMwp).toBe(5.96);
    const cust = (await http.get(`/api/v1/customers/${c}`).set(bearer(t)).expect(200)).body;
    expect(cust).toMatchObject({ siteCount: 3, capacityMwp: 5.96 });
  });

  it('has 158 sites incl. long-an-1 across >=3 vendors, idempotently', async () => {
    const q = () => http.get('/api/v1/sites?pageSize=100').set(bearer(dtAdmin)).expect(200).then((r) => r.body);
    const list = await q();
    expect(list.total).toBe(158);
    expect(new Set(list.items.map((s: { connectorVendor: string }) => s.connectorVendor)).size).toBeGreaterThanOrEqual(3);
    const la1 = (await http.get('/api/v1/sites?q=long-an-1').set(bearer(dtAdmin)).expect(200)).body.items.find((s: { slug: string }) => s.slug === 'long-an-1'); // 158 rows > one page
    expect(la1).toMatchObject({ name: 'NM ĐMT Long An 1', capacityKwp: 5200, status: 'giam_hieu_suat', customerName: 'Công ty CP DT Solar Long An' });
    const ds = app.get(DataSource);
    const dev = async () => Number((await ds.query('SELECT COUNT(*) n FROM devices d JOIN sites s ON s.id = d.site_id WHERE s.slug = ?', ['long-an-1']))[0].n);
    const before = await dev();
    await runSeed(ds);
    expect((await q()).total).toBe(158);
    expect(await dev()).toBe(before);
    expect(Number((await ds.query('SELECT COUNT(*) n FROM devices'))[0].n)).toBeGreaterThan(0);
  });

  it('dashboard counts and customer site counts come from sites; aiSuggestion.siteId is a real decimal id', async () => {
    const d = (await http.get('/api/v1/dashboard').set(bearer(dtAdmin)).expect(200)).body;
    expect(d.kpis).toMatchObject({ plants: 158, capacityMwp: 86.24 });
    expect(d.plantStatus).toEqual({ hoat_dong: 130, giam_hieu_suat: 20, su_co: 8 });
    expect(d.aiSuggestion).toMatchObject({ alertId: expect.stringMatching(/^\d+$/), fixtureKey: 'alert-la1-output-drop' });
    expect(d.aiSuggestion.siteId).toMatch(/^\d+$/);
    const la1 = (await http.get('/api/v1/sites?q=long-an-1').set(bearer(dtAdmin)).expect(200)).body.items[0];
    expect(d.aiSuggestion.siteId).toBe(la1.id);
    const detail = (await http.get(`/api/v1/sites/${la1.id}`).set(bearer(dtAdmin)).expect(200)).body;
    expect(detail.devices.some((x: { serial: string; status: string }) => x.serial === 'LONG-AN-1-INV-02' && x.status === 'warning')).toBe(true);
    const pages = [1, 2].map((p) => http.get(`/api/v1/customers?pageSize=100&page=${p}`).set(bearer(dtAdmin)).expect(200).then((r) => r.body.items));
    const cs = (await Promise.all(pages)).flat() as { name: string; siteCount: number; capacityMwp: number }[]; // 126 customers > one page
    expect(cs.find((c) => c.name === 'Công ty CP Năng Lượng Long An')).toMatchObject({ siteCount: 2, capacityMwp: 3.86 });
    expect(cs.reduce((n, c) => n + c.siteCount, 0)).toBe(158);
  });

  it('the dashboard drops the AI hint instead of leaking a slug when long-an-1 is gone', async () => {
    const ds = app.get(DataSource);
    await ds.query("UPDATE sites SET deleted_at = '2025-01-20 00:00:00' WHERE slug = 'long-an-1' AND organization_id = (SELECT id FROM organizations WHERE code = 'DTSOLAR')");
    try {
      const d = (await http.get('/api/v1/dashboard').set(bearer(dtAdmin)).expect(200)).body;
      expect(d.aiSuggestion).toBeNull();
      expect(d.kpis.plants).toBe(157);
    } finally {
      await ds.query("UPDATE sites SET deleted_at = NULL WHERE slug = 'long-an-1' AND organization_id = (SELECT id FROM organizations WHERE code = 'DTSOLAR')");
    }
  });

  it('demo /plants routes are gone; alerts/tickets/technicians still work', async () => {
    for (const p of ['/plants', '/plants/long-an-1', '/plants/long-an-1/timeseries']) await http.get(`/api/v1${p}`).set(bearer(dtAdmin)).expect(404);
    await http.get('/api/v1/alerts').set(bearer(dtAdmin)).expect(200);
    await http.get('/api/v1/tickets').set(bearer(dtAdmin)).expect(200);
    await http.get('/api/v1/technicians').set(bearer(dtAdmin)).expect(200);
  });

  it('site and device are linkable file entity types', () => {
    expect(app.get(FileLinkRegistry).types()).toEqual(expect.arrayContaining(['customer', 'device', 'site']));
  });

  it('files can only attach to own-org sites', async () => {
    const mine = (await postSite(owner, site({ slug: 'file-1' })).expect(201)).body.id;
    const theirs = (await postSite(other, site({ customerId: foreignCust, slug: 'file-2' })).expect(201)).body.id;
    const up = (id: string) => http.post('/api/v1/files').set(bearer(owner)).field('module', 'documents').field('entityType', 'site').field('entityId', id).attach('file', Buffer.from('%PDF-1.4 x'), { filename: 'a.pdf', contentType: 'application/pdf' });
    await up(theirs).expect(404);
    await up(mine).expect(201);
  });

  it('permission migration is idempotent and tracks ROLE_PERMISSIONS', async () => {
    const ds = app.get(DataSource);
    const qr = ds.createQueryRunner();
    const org = (await ds.query('SELECT id FROM organizations WHERE code = ?', [created[0]]))[0].id;
    await ds.query("UPDATE roles SET permissions = JSON_REMOVE(permissions, JSON_UNQUOTE(JSON_SEARCH(permissions, 'one', 'sites:read'))) WHERE organization_id = ? AND code = 'VIEWER'", [org]);
    await ds.query("UPDATE roles SET permissions = JSON_REMOVE(permissions, JSON_UNQUOTE(JSON_SEARCH(permissions, 'one', 'devices:write'))) WHERE organization_id = ? AND code = 'MANAGER'", [org]);
    const mig = new SitesPermissions1796800040992();
    await mig.up(qr);
    await mig.up(qr); // twice: no duplicates
    for (const role of Object.values(RoleCode)) {
      const [r] = await ds.query('SELECT permissions FROM roles WHERE organization_id = ? AND code = ?', [org, role]);
      const perms: string[] = typeof r.permissions === 'string' ? JSON.parse(r.permissions) : r.permissions;
      expect([...perms].sort()).toEqual([...ROLE_PERMISSIONS[role]].sort());
    }
    await qr.release();
  });

  it('signup defaults include the new permissions', async () => {
    const t = await signup();
    const me = (await http.get('/api/v1/auth/me').set(bearer(t)).expect(200)).body;
    expect(JSON.stringify(me)).toContain('sites:write');
    await http.get('/api/v1/sites').set(bearer(t)).expect(200);
  });
});

const org = async (code: string) => (await app.get(DataSource).query('SELECT id FROM organizations WHERE code = ?', [code]))[0].id as string;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** Runs `during` while a second connection holds a row lock; the HTTP request fired by `fire` must block until commit. */
async function holdLock(table: 'customers' | 'sites', id: string, fire: () => PromiseLike<{ status: number }>, during: (q: (sql: string, p?: unknown[]) => Promise<unknown>) => Promise<void>) {
  const qr = app.get(DataSource).createQueryRunner();
  await qr.connect();
  await qr.startTransaction();
  try {
    await qr.query(`SELECT id FROM ${table} WHERE id = ? FOR UPDATE`, [id]);
    let settled = false;
    const p = Promise.resolve(fire()).then((r) => { settled = true; return r; });
    await sleep(500);
    expect(settled).toBe(false); // the request is waiting on the parent row lock
    await during((sql, params) => qr.query(sql, params));
    await qr.commitTransaction();
    return await p;
  } catch (e) {
    await qr.rollbackTransaction().catch(() => undefined);
    throw e;
  } finally {
    await qr.release();
  }
}

describe('parent/child integrity', () => {
  const n = async (sql: string, p: unknown[]) => Number((await app.get(DataSource).query(sql, p))[0].n);
  const mkSite = async (t: string, customerId: string, slug: string) => (await postSite(t, site({ customerId, slug })).expect(201)).body.id as string;

  it('customer delete is blocked (409) while it has active sites, allowed after they are removed; everything stays consistent', async () => {
    const t = await signup();
    const c = await mkCustomer(t);
    const s = (await postSite(t, site({ customerId: c, slug: 'cd-1', devices: [{ type: 'meter', vendor: 'deye', serial: serial() }] })).expect(201)).body;
    const r = await http.delete(`/api/v1/customers/${c}`).set(bearer(t)).expect(409);
    expect(r.body.message).toBe('Khách hàng còn công trình đang hoạt động');
    expect((await http.get(`/api/v1/customers/${c}`).set(bearer(t)).expect(200)).body.siteCount).toBe(1);
    expect((await http.get(`/api/v1/sites/${s.id}`).set(bearer(t)).expect(200)).body.customer.id).toBe(c);
    expect((await http.get('/api/v1/sites').set(bearer(t)).expect(200)).body.items[0].customerName).toBe('KH site');
    expect((await http.get(`/api/v1/sites/${s.id}/devices`).set(bearer(t)).expect(200)).body).toHaveLength(1);
    expect((await http.get('/api/v1/dashboard').set(bearer(t)).expect(200)).body.kpis).toMatchObject({ customers: 1, plants: 1 });
    await http.delete(`/api/v1/customers/${c}`).set(bearer(other)).expect(404); // foreign org: 404, not 409
    await http.delete(`/api/v1/sites/${s.id}`).set(bearer(t)).expect(204);
    await http.delete(`/api/v1/customers/${c}`).set(bearer(t)).expect(204);
    await http.get(`/api/v1/customers/${c}`).set(bearer(t)).expect(404);
    expect((await http.get('/api/v1/sites').set(bearer(t)).expect(200)).body.total).toBe(0);
    expect((await http.get('/api/v1/dashboard').set(bearer(t)).expect(200)).body.kpis).toMatchObject({ customers: 0, plants: 0 });
    await postSite(t, site({ customerId: c, slug: 'cd-2' })).expect(404); // deleted customer cannot get new sites
  });

  it('site create vs customer delete: the create waits on the customer lock and then 404s; no live site under a deleted customer', async () => {
    const c = await mkCustomer(owner);
    const res = await holdLock('customers', c, () => postSite(owner, site({ customerId: c, slug: 'race-1' })),
      async (q) => { await q('UPDATE customers SET deleted_at = NOW(6) WHERE id = ?', [c]); });
    expect(res.status).toBe(404);
    expect(await n('SELECT COUNT(*) n FROM sites WHERE customer_id = ?', [c])).toBe(0);
  });

  it('customer delete vs site create: the delete takes the lock first, sees the committed site and returns 409', async () => {
    const c = await mkCustomer(owner);
    const orgId = await org(created[0]);
    const res = await holdLock('customers', c, () => http.delete(`/api/v1/customers/${c}`).set(bearer(owner)),
      async (q) => { await q("INSERT INTO sites (organization_id, customer_id, name, slug) VALUES (?, ?, 'Race', 'race-2')", [orgId, c]); });
    expect(res.status).toBe(409);
    expect(await n('SELECT COUNT(*) n FROM customers WHERE id = ? AND deleted_at IS NULL', [c])).toBe(1);
    expect(await n('SELECT COUNT(*) n FROM sites WHERE customer_id = ? AND deleted_at IS NULL', [c])).toBe(1);
  });

  it('site reassign vs customer delete: the PATCH waits, then 404s and the site keeps its customer', async () => {
    const c1 = await mkCustomer(owner);
    const c2 = await mkCustomer(owner);
    const sid = await mkSite(owner, c1, 'race-3');
    const res = await holdLock('customers', c2, () => http.patch(`/api/v1/sites/${sid}`).set(bearer(owner)).send({ customerId: c2 }),
      async (q) => { await q('UPDATE customers SET deleted_at = NOW(6) WHERE id = ?', [c2]); });
    expect(res.status).toBe(404);
    expect((await http.get(`/api/v1/sites/${sid}`).set(bearer(owner)).expect(200)).body.customerId).toBe(c1);
  });

  it('device create vs site delete: the create waits on the site lock and then 404s; no live device under a deleted site', async () => {
    const sid = await mkSite(owner, cust, 'race-4');
    const res = await holdLock('sites', sid, () => http.post(`/api/v1/sites/${sid}/devices`).set(bearer(owner)).send({ type: 'meter', vendor: 'deye', serial: serial() }),
      async (q) => { await q('UPDATE sites SET deleted_at = NOW(6) WHERE id = ?', [sid]); await q('UPDATE devices SET deleted_at = NOW(6) WHERE site_id = ?', [sid]); });
    expect(res.status).toBe(404);
    expect(await n('SELECT COUNT(*) n FROM devices WHERE site_id = ?', [sid])).toBe(0);
  });

  it('site delete vs device create: the delete takes the site lock first and soft-deletes the committed device too', async () => {
    const sid = await mkSite(owner, cust, 'race-5');
    const orgId = await org(created[0]);
    const res = await holdLock('sites', sid, () => http.delete(`/api/v1/sites/${sid}`).set(bearer(owner)),
      async (q) => { await q("INSERT INTO devices (organization_id, site_id, type, vendor, serial) VALUES (?, ?, 'meter', 'deye', ?)", [orgId, sid, serial()]); });
    expect(res.status).toBe(204);
    expect(await n('SELECT COUNT(*) n FROM devices WHERE site_id = ? AND deleted_at IS NULL', [sid])).toBe(0);
    expect(await n('SELECT COUNT(*) n FROM devices WHERE site_id = ?', [sid])).toBe(1);
  });
});

describe('real-clock org snapshots (#183)', () => {
  it('customer summary and dashboard count every customer/site created a moment ago (no demo_now, cutoff is DB time)', async () => {
    const t = await signup();
    const cs: string[] = [];
    for (let i = 0; i < 4; i++) cs.push(await mkCustomer(t));
    for (const [i, c] of cs.entries()) for (const k of [10.5, 20.25]) { await postSite(t, { customerId: c, name: `RC ${i}-${k}`, capacityKwp: k }).expect(201); }
    const sum = (await http.get('/api/v1/customers').set(bearer(t)).expect(200)).body.summary;
    expect(sum).toMatchObject({ total: 4, newLast7Days: { total: 4 } });
    const d = (await http.get('/api/v1/dashboard').set(bearer(t)).expect(200)).body;
    expect(d.kpis).toMatchObject({ customers: 4, plants: 8, capacityMwp: 0.12 }); // 4 x (10,5 + 20,25) = 123 kWp
  });
});

describe('snapshots when Node time is behind DB time (#183)', () => {
  it('rows the DB stamped "in the future" of Node still count in the customer summary and dashboard', async () => {
    const t = await signup();
    const c = await mkCustomer(t);
    await postSite(t, { customerId: c, name: 'Behind', capacityKwp: 1000 }).expect(201);
    // Node's Date only (timers/IO stay real) one hour behind the DB: created_at is now an hour AFTER Node's "now".
    jest.useFakeTimers({ now: Date.now() - 3_600_000, doNotFake: ['nextTick', 'setImmediate', 'clearImmediate', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'queueMicrotask', 'performance', 'hrtime'] });
    try {
      expect(Date.now()).toBeLessThan((await app.get(DataSource).query('SELECT UNIX_TIMESTAMP(NOW(3)) * 1000 AS n'))[0].n - 3_000_000);
      expect((await http.get('/api/v1/customers').set(bearer(t)).expect(200)).body.summary).toMatchObject({ total: 1, newLast7Days: { total: 1 } });
      expect((await http.get('/api/v1/dashboard').set(bearer(t)).expect(200)).body.kpis).toMatchObject({ customers: 1, plants: 1, capacityMwp: 1 });
    } finally { jest.useRealTimers(); }
  });
});

describe('decimal capacity sums', () => {
  it('are aggregated exactly in SQL (these float sums would drift to 14.999999999999998 kWp)', async () => {
    expect(0.69 + 4.02 + 10.29).toBeLessThan(15); // float drift this test guards against: 15 kWp = 0.015 MWp must round to 0.02
    const t = await signup();
    const c = await mkCustomer(t);
    for (const [i, kwp] of [0.69, 4.02, 10.29].entries()) await postSite(t, { customerId: c, name: `D${i}`, capacityKwp: kwp }).expect(201);
    const list = (await http.get('/api/v1/sites').set(bearer(t)).expect(200)).body;
    expect(list.summary.capacityMwp).toBe(0.02);
    expect((await http.get(`/api/v1/customers/${c}`).set(bearer(t)).expect(200)).body).toMatchObject({ siteCount: 3, capacityMwp: 0.02 });
    expect((await http.get('/api/v1/dashboard').set(bearer(t)).expect(200)).body.kpis.capacityMwp).toBe(0.02);
  });
});

describe('seed repair', () => {
  it('restores a missing seeded device, keeps soft-deleted ones deleted, and a rerun changes nothing', async () => {
    const ds = app.get(DataSource);
    const dtOrg = await org('DTSOLAR');
    const cnt = async () => Number((await ds.query('SELECT COUNT(*) n FROM devices WHERE organization_id = ?', [dtOrg]))[0].n);
    const snapshot = async () => JSON.stringify(await ds.query('SELECT id, serial, status, updated_at, deleted_at FROM devices WHERE organization_id = ? ORDER BY id', [dtOrg]));
    const before = await cnt();
    await ds.query("DELETE FROM devices WHERE organization_id = ? AND serial = 'LONG-AN-1-DL-01'", [dtOrg]);
    await ds.query("UPDATE devices SET deleted_at = NOW(6) WHERE organization_id = ? AND serial = 'LONG-AN-2-DL-01'", [dtOrg]);
    await ds.query("UPDATE devices SET status = 'offline' WHERE organization_id = ? AND serial = 'LONG-AN-2-INV-01'", [dtOrg]); // user edit
    try {
      await runSeed(ds);
      expect(await cnt()).toBe(before); // the hard-deleted row is back, the soft-deleted one was not duplicated
      expect((await ds.query("SELECT deleted_at FROM devices WHERE organization_id = ? AND serial = 'LONG-AN-1-DL-01'", [dtOrg]))[0].deleted_at).toBeNull();
      expect((await ds.query("SELECT deleted_at FROM devices WHERE organization_id = ? AND serial = 'LONG-AN-2-DL-01'", [dtOrg]))[0].deleted_at).not.toBeNull();
      expect((await ds.query("SELECT status FROM devices WHERE organization_id = ? AND serial = 'LONG-AN-2-INV-01'", [dtOrg]))[0].status).toBe('offline');
      const snap = await snapshot();
      await runSeed(ds);
      expect(await snapshot()).toBe(snap);
    } finally {
      await ds.query("UPDATE devices SET deleted_at = NULL WHERE organization_id = ? AND serial = 'LONG-AN-2-DL-01'", [dtOrg]);
      await ds.query("UPDATE devices SET status = 'online' WHERE organization_id = ? AND serial = 'LONG-AN-2-INV-01'", [dtOrg]);
    }
  });
});
