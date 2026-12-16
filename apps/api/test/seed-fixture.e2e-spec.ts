import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module';
import { setupApp } from '../src/app.setup';
import { loadEnv } from '../src/config/env';
import { runSeed } from '../src/database/seeds/seed';
import { bearer, loginToken } from './helpers';

loadEnv();
let app: INestApplication;
let ds: DataSource;
let http: ReturnType<typeof request>;
let org: string;
const rows = async (sql: string, p: unknown[] = []) => (await ds.query(sql, [org, ...p])) as Record<string, string>[];
const one = async (sql: string, p: unknown[] = []) => (await rows(sql, p))[0];

/** Row checksums of everything the F4b seed owns (updated_at included, so any touched row changes it). */
async function snapshot() {
  const t = async (table: string, cols: string) => (await one(`SELECT COUNT(*) n, COALESCE(SUM(hashtext(concat_ws('|', ${cols}))::bigint), 0) crc FROM "${table}" WHERE organization_id = $1`)) as Record<string, string>;
  return {
    customers: await t('customers', 'id, code, name, type, status, province, contact_name, contact_salutation, contact_title, phone, email, created_at, updated_at, deleted_at'),
    sites: await t('sites', 'id, slug, name, customer_id, capacity_kwp, status, connector_vendor, connector_config, created_at, updated_at, deleted_at'),
    devices: await t('devices', 'id, serial, vendor, model, rated_kw, status, created_at, updated_at, deleted_at'),
    demoNow: (await ds.query('SELECT demo_now FROM organizations WHERE id = $1', [org]))[0].demo_now as Date,
  };
}

beforeAll(async () => {
  process.env.AUTH_THROTTLE_LIMIT = '1000';
  const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
  app = mod.createNestApplication();
  setupApp(app);
  await app.init();
  await app.listen(0, '127.0.0.1'); // #112: loopback-only, see test/env.ts
  ds = app.get(DataSource);
  await runSeed(ds);
  http = request(app.getHttpServer());
  org = (await ds.query("SELECT id FROM organizations WHERE code = 'DTSOLAR'"))[0].id;
});
afterAll(async () => { await app.close(); });

describe('F4b seed: DTSOLAR customers and sites', () => {
  it('sets demo_now to 20/01/2025 12:45 VN (05:45Z)', async () => {
    expect((await snapshot()).demoNow.toISOString()).toBe('2025-01-20T05:45:00.000Z');
  });

  it('serves 126 customers (98 DN / 28 Hộ, 113 active / 13 inactive) and 158 sites totalling 86,24 MWp via the API', async () => {
    const t = await loginToken(app, 'DTSOLAR', 'admin@dtsolar.vn');
    const c = (await http.get('/api/v1/customers?pageSize=100').set(bearer(t)).expect(200)).body;
    expect(c.total).toBe(126);
    expect(c.summary).toMatchObject({ total: 126, enterprise: 98, active: 113 });
    const s = (await http.get('/api/v1/sites?pageSize=100').set(bearer(t)).expect(200)).body;
    expect(s.total).toBe(158);
    expect(s.summary).toMatchObject({ total: 158, capacityMwp: 86.24 });
    expect(s.summary.byStatus).toMatchObject({ dang_hoat_dong: 130, giam_hieu_suat: 20, su_co: 8 });
  });

  it('page 1 under created_at desc, id desc is the spec 2.2 list with its site counts and capacities', async () => {
    const page = await rows(`SELECT c.code, c.name, c.type, c.status, c.province, COUNT(s.id) sites, COALESCE(SUM(s.capacity_kwp), 0) kwp
      FROM customers c LEFT JOIN sites s ON s.customer_id = c.id AND s.deleted_at IS NULL
      WHERE c.organization_id = $1 AND c.deleted_at IS NULL GROUP BY c.id ORDER BY c.created_at DESC, c.id DESC LIMIT 10`);
    expect(page.map((r) => [r.name, r.type, r.province, Number(r.sites), Number(r.kwp), r.status])).toEqual([
      ['Công ty CP ABC Solar', 'doanh_nghiep', 'TP. Hồ Chí Minh', 12, 18500, 'active'],
      ['Nhà máy Gỗ An Phát', 'doanh_nghiep', 'Bình Dương', 5, 8200, 'active'],
      ['Trang trại Bình Minh', 'ho_san_xuat', 'Tây Ninh', 3, 2400, 'active'],
      ['Kho lạnh Bình Dương', 'doanh_nghiep', 'Bình Dương', 4, 5600, 'inactive'],
      ['Nhà máy Cần Thơ', 'doanh_nghiep', 'Cần Thơ', 6, 7800, 'active'],
      ['Trang trại Tây Ninh', 'ho_san_xuat', 'Tây Ninh', 2, 1200, 'active'],
      ['Công ty TNHH Minh Long', 'doanh_nghiep', 'Đồng Nai', 7, 10000, 'active'],
      ['Nhà máy Việt Phát', 'doanh_nghiep', 'Long An', 4, 6400, 'active'],
      ['Công ty CP Nam Việt', 'doanh_nghiep', 'TP. Hồ Chí Minh', 5, 4900, 'active'],
      ['Hợp tác xã Nông nghiệp Hòa Phú', 'ho_san_xuat', 'Đồng Nai', 3, 2100, 'inactive'],
    ]);
  });

  it('7-day deltas hold: 5 customers (4 DN) and 3 sites (2.800 kWp) created in 14-20/01/2025', async () => {
    const w = ['2025-01-13 17:00:00', '2025-01-20 17:00:00'];
    expect(Number((await one('SELECT COUNT(*) n FROM customers WHERE organization_id = $1 AND created_at >= $2 AND created_at < $3', w)).n)).toBe(5);
    expect(Number((await one("SELECT COUNT(*) n FROM customers WHERE organization_id = $1 AND type = 'doanh_nghiep' AND created_at >= $2 AND created_at < $3", w)).n)).toBe(4);
    const s = await one('SELECT COUNT(*) n, SUM(capacity_kwp) kwp FROM sites WHERE organization_id = $1 AND created_at >= $2 AND created_at < $3', w);
    expect([Number(s.n), Number(s.kwp)]).toEqual([3, 2800]);
    expect(Number((await one('SELECT COUNT(*) n FROM customers WHERE organization_id = $1 AND created_at > $2', ['2025-01-20 05:45:00'])).n)).toBe(0);
    expect(Number((await one('SELECT COUNT(*) n FROM sites WHERE organization_id = $1 AND created_at > $2', ['2025-01-20 05:45:00'])).n)).toBe(0);
  });

  it('has the named records', async () => {
    const la1 = await one("SELECT s.name, s.capacity_kwp, s.connector_vendor, s.connection_status, s.status, c.name cust FROM sites s JOIN customers c ON c.id = s.customer_id WHERE s.organization_id = $1 AND s.slug = 'long-an-1'");
    expect(la1).toMatchObject({ name: 'NM ĐMT Long An 1', connector_vendor: 'sungrow', connection_status: 'da_ket_noi', cust: 'Công ty CP DT Solar Long An' });
    expect(Number(la1.capacity_kwp)).toBe(5200); // the site's own capacity; the org-wide 86,24 MWp is no longer authored onto it (#157)
    expect((await one("SELECT name FROM sites WHERE organization_id = $1 AND slug = 'long-an-2'")).name).toBe('NM ĐMT Long An 3');
    expect(await one("SELECT 1 x FROM sites WHERE organization_id = $1 AND name = 'NM ĐMT Long An 2'")).toBeUndefined(); // projects/add default creates it
    expect(await one("SELECT name FROM sites WHERE organization_id = $1 AND name = 'Trạm mái Cần Thơ'")).toBeDefined();
    const dev = (site: string) => rows('SELECT d.serial FROM devices d JOIN sites s ON s.id = d.site_id WHERE d.organization_id = $1 AND s.slug = $2 AND d.type = \'inverter\' AND d.deleted_at IS NULL ORDER BY d.serial', [site]);
    expect((await dev('long-an-1')).map((d) => d.serial)).toEqual([1, 2, 3, 4, 5, 6, 7].map((n) => `LONG-AN-1-INV-0${n}`));
    expect((await dev('binh-duong-kho-lanh')).map((d) => d.serial)).toEqual([1, 2, 3].map((n) => `BINH-DUONG-KHO-LANH-INV-0${n}`));
    expect((await dev('can-tho')).length).toBe(2);
    expect((await dev('tay-ninh')).length).toBe(1);
    expect(await one("SELECT 1 x FROM sites WHERE organization_id = $1 AND status = 'ban_nhap'")).toBeUndefined();
  });

  it('has the customer contacts of design 04/05 and the literal KH-0001 name', async () => {
    expect(await one("SELECT name, contact_name, contact_salutation, contact_title, phone, email, province FROM customers WHERE organization_id = $1 AND code = 'KH-0009'")).toEqual({
      name: 'Công ty CP DT Solar Long An', contact_name: 'Trần Quốc Bảo', contact_salutation: 'Anh', contact_title: null, phone: '0912 345 678', email: 'bao.tran@dtsolar.com.vn', province: 'Long An' });
    expect(await one("SELECT contact_name, contact_salutation, contact_title, phone, email FROM customers WHERE organization_id = $1 AND code = 'KH-0010'")).toEqual({
      contact_name: 'Nguyễn Văn Minh', contact_salutation: 'Anh', contact_title: 'Giám đốc kỹ thuật', phone: '0903 123 456', email: 'minh.nguyen@abcsolar.vn' });
    expect((await one("SELECT name FROM customers WHERE organization_id = $1 AND code = 'KH-0001'")).name).toBe('Công ty CP Năng Lượng Long An');
  });

  it('a second run changes nothing (counts, row checksums incl. updated_at, demo_now)', async () => {
    const before = await snapshot();
    await runSeed(ds);
    expect(await snapshot()).toEqual(before);
  });

  it('converges an old-seed database to the spec on re-run and never moves demo_now', async () => {
    const before = await snapshot();
    await ds.query("UPDATE sites SET name = 'NM ĐMT Long An 2', capacity_kwp = 1800, connector_vendor = 'huawei_fusionsolar' WHERE organization_id = $1 AND slug IN ('long-an-1','tay-ninh')", [org]);
    await ds.query("UPDATE customers SET name = 'Công ty CP Năng lượng Long An' WHERE organization_id = $1 AND code = 'KH-0001'", [org]);
    await ds.query("UPDATE customers SET contact_salutation = NULL, email = NULL WHERE organization_id = $1 AND code = 'KH-0009'", [org]);
    await ds.query("UPDATE devices SET created_at = NOW(), updated_at = NOW() WHERE organization_id = $1 AND serial = 'LONG-AN-1-INV-01'", [org]);
    await ds.query("UPDATE devices SET updated_at = NOW() WHERE organization_id = $1 AND serial = 'LONG-AN-1-INV-03'", [org]); // correct created_at, only updated_at drifted // old DB: device stamped at seed time
    await ds.query("UPDATE devices SET deleted_at = NOW() WHERE organization_id = $1 AND serial = 'LONG-AN-1-INV-07'", [org]); // soft-deleted is never resurrected
    await ds.query('UPDATE organizations SET demo_now = $1 WHERE id = $2', ['2030-01-01 00:00:00', org]);
    await runSeed(ds);
    const after = await snapshot();
    expect(after.demoNow.toISOString()).toBe('2030-01-01T00:00:00.000Z'); // set only while NULL
    expect((await one("SELECT name, capacity_kwp, connector_vendor FROM sites WHERE organization_id = $1 AND slug = 'long-an-1'"))).toMatchObject({ name: 'NM ĐMT Long An 1', connector_vendor: 'sungrow' });
    expect(Number((await one("SELECT capacity_kwp c FROM sites WHERE organization_id = $1 AND slug = 'tay-ninh'")).c)).toBe(600);
    expect((await one("SELECT name FROM customers WHERE organization_id = $1 AND code = 'KH-0001'")).name).toBe('Công ty CP Năng Lượng Long An');
    expect((await one("SELECT contact_salutation s, email FROM customers WHERE organization_id = $1 AND code = 'KH-0009'"))).toMatchObject({ s: 'Anh', email: 'bao.tran@dtsolar.com.vn' });
    expect(after.customers.n).toBe(before.customers.n);
    expect(after.devices).toEqual({ ...before.devices, crc: expect.anything() }); // same count; timestamps below
    const d1 = await one("SELECT d.created_at c, d.updated_at u, s.created_at sc FROM devices d JOIN sites s ON s.id = d.site_id WHERE d.organization_id = $1 AND d.serial = 'LONG-AN-1-INV-01'");
    const d3 = await one("SELECT d.created_at c, d.updated_at u, s.created_at sc FROM devices d JOIN sites s ON s.id = d.site_id WHERE d.organization_id = $1 AND d.serial = 'LONG-AN-1-INV-03'");
    expect([d3.c, d3.u]).toEqual([d3.sc, d3.sc]);
    expect([d1.c, d1.u]).toEqual([d1.sc, d1.sc]); // fresh-seed value: the site's backdated created_at
    expect(Number((await one("SELECT COUNT(*) n FROM devices WHERE organization_id = $1 AND created_at > '2025-01-20 05:45:00'")).n)).toBe(0);
    await ds.query("UPDATE devices SET deleted_at = NULL WHERE organization_id = $1 AND serial = 'LONG-AN-1-INV-07'", [org]);
    await ds.query('UPDATE organizations SET demo_now = $1 WHERE id = $2', [before.demoNow, org]);
    await runSeed(ds);
    expect((await snapshot()).demoNow).toEqual(before.demoNow);
  }, 120_000); // two full seed runs that re-anchor the F4c telemetry; slow CI runners exceed the 30 s default
});
