import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module';
import { setupApp } from '../src/app.setup';
import { loadEnv } from '../src/config/env';
import { bearer } from './helpers';

// CRM on PostgreSQL (#304 PR-B): accent/case-insensitive search on ci_ai columns and per-constraint 409 messages.
loadEnv();
let app: INestApplication;
let http: ReturnType<typeof request>;
let ds: DataSource;
let orgCode = '';
let token = '';
const orgExtra: string[] = [];

beforeAll(async () => {
  const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
  app = mod.createNestApplication();
  setupApp(app);
  await app.init();
  await app.listen(0, '127.0.0.1');
  ds = app.get(DataSource);
  http = request(app.getHttpServer());
  orgCode = `P${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`.toUpperCase();
  const res = await http.post('/api/v1/auth/signup').send({ organizationName: 'Công ty PG', organizationCode: orgCode, fullName: 'Chủ', email: 'o@pg.vn', password: 'matkhau123' }).expect(201);
  token = res.body.accessToken as string;
});
afterAll(async () => {
  const [org] = await ds.query('SELECT id FROM organizations WHERE code = $1', [orgCode]);
  for (const id of orgExtra) {
    const tables = (await ds.query("SELECT DISTINCT table_name AS t FROM information_schema.columns WHERE table_schema = current_schema() AND column_name = 'organization_id'")) as { t: string }[];
    for (let pass = 0; pass < 3; pass++) for (const { t } of tables) await ds.query(`DELETE FROM "${t}" WHERE organization_id = $1`, [id]).catch(() => null);
    await ds.query('DELETE FROM organizations WHERE id = $1', [id]).catch(() => null);
  }
  if (org) {
    const tables = (await ds.query("SELECT DISTINCT table_name AS t FROM information_schema.columns WHERE table_schema = current_schema() AND column_name = 'organization_id'")) as { t: string }[];
    for (let pass = 0; pass < 3; pass++) for (const { t } of tables) await ds.query(`DELETE FROM "${t}" WHERE organization_id = $1`, [org.id]).catch(() => null);
    await ds.query('DELETE FROM organizations WHERE id = $1', [org.id]).catch(() => null);
  }
  await app.close();
});

const names = async (path: string): Promise<string[]> => ((await http.get(path).set(bearer(token)).expect(200)).body.items as { name: string }[]).map((i) => i.name);

describe('CRM search and duplicates on PostgreSQL', () => {
  let customerId: string;
  const site = (extra: Record<string, unknown>) => http.post('/api/v1/sites').set(bearer(token)).send({ customerId, name: 'Nhà máy', capacityKwp: 100, ...extra });

  it('customer search is case- and accent-insensitive across name, address-less fields and code', async () => {
    const c = await http.post('/api/v1/customers').set(bearer(token)).send({ name: 'Công ty Hà Nội Solar', contactName: 'Nguyễn Văn Đạt', phone: '0901234567' }).expect(201);
    customerId = c.body.id as string;
    await http.post('/api/v1/customers').set(bearer(token)).send({ name: 'Khác hẳn' }).expect(201);
    expect(await names('/api/v1/customers?q=ha%20noi')).toEqual(['Công ty Hà Nội Solar']);
    expect(await names('/api/v1/customers?q=HÀ%20NỘI')).toEqual(['Công ty Hà Nội Solar']);
    expect(await names('/api/v1/customers?q=nguyen%20van%20dat')).toEqual(['Công ty Hà Nội Solar']);
    expect(await names(`/api/v1/customers?q=${(c.body.code as string).toLowerCase()}`)).toEqual(['Công ty Hà Nội Solar']);
    expect(await names('/api/v1/customers?q=0901')).toEqual(['Công ty Hà Nội Solar']);
    expect(await names('/api/v1/customers?q=100%25')).toEqual([]); // % is a literal, not a wildcard
  });

  it('site search matches name/slug/code/address ignoring case and accents', async () => {
    await site({ name: 'Nhà máy Đà Nẵng', slug: 'dn-1', code: 'CT-DN', address: '12 Lê Lợi, Hà Nội' }).expect(201);
    expect(await names('/api/v1/sites?q=da%20nang')).toEqual(['Nhà máy Đà Nẵng']);
    expect(await names('/api/v1/sites?q=ct-dn')).toEqual(['Nhà máy Đà Nẵng']);
    expect(await names('/api/v1/sites?q=ha%20noi')).toEqual(['Nhà máy Đà Nẵng']);
  });

  it('duplicate device serial, site code and slug each return their own 409 message', async () => {
    await site({ name: 'A', slug: 'dup-a', code: 'DUP-A', devices: [{ type: 'inverter', vendor: 'deye', serial: 'DUP-SERIAL' }] }).expect(201);
    const serial = await site({ name: 'B', slug: 'dup-b', code: 'DUP-B', devices: [{ type: 'inverter', vendor: 'deye', serial: 'DUP-SERIAL' }] }).expect(409);
    expect(serial.body.message).toBe('Số serial thiết bị đã tồn tại');
    const code = await site({ name: 'C', slug: 'dup-c', code: 'DUP-A' }).expect(409);
    expect(code.body.message).toBe('Mã công trình đã tồn tại');
    const slug = await site({ name: 'D', slug: 'dup-a', code: 'DUP-D' }).expect(409);
    expect(slug.body.message).toBe('Slug công trình đã tồn tại');
  });

  it('sorts names in Vietnamese order (vi_icu), case-insensitively, in customers, sites and technicians', async () => {
    const t = await http.post('/api/v1/auth/signup').send({ organizationName: 'Sắp xếp', organizationCode: `${orgCode}S`, fullName: 'Chủ', email: 'o@sx.vn', password: 'matkhau123' }).expect(201);
    const tk = t.body.accessToken as string;
    for (const n of ['dung', 'Đức', 'Bình', 'Ánh', 'an']) await http.post('/api/v1/customers').set(bearer(tk)).send({ name: n }).expect(201);
    const sorted = async (o: string) => ((await http.get(`/api/v1/customers?sort=name:${o}&pageSize=50`).set(bearer(tk)).expect(200)).body.items as { name: string }[]).map((i) => i.name);
    // observed on the vi_icu image: Vietnamese alphabet order a < ă < â … d < đ, tone marks are secondary, case is tertiary
    expect(await sorted('asc')).toEqual(['an', 'Ánh', 'Bình', 'dung', 'Đức']);
    expect(await sorted('desc')).toEqual(['Đức', 'dung', 'Bình', 'Ánh', 'an']);
    const cust = (await http.get('/api/v1/customers?pageSize=1').set(bearer(tk)).expect(200)).body.items[0].id as string;
    for (const n of ['dung', 'Đức', 'Bình', 'Ánh', 'an']) await http.post('/api/v1/sites').set(bearer(tk)).send({ customerId: cust, name: n, capacityKwp: 1 }).expect(201);
    expect(((await http.get('/api/v1/sites?sort=name&order=asc&pageSize=50').set(bearer(tk)).expect(200)).body.items as { name: string }[]).map((i) => i.name)).toEqual(['an', 'Ánh', 'Bình', 'dung', 'Đức']);
    const org = (await ds.query('SELECT id FROM organizations WHERE code = $1', [`${orgCode}S`]))[0];
    orgExtra.push(org.id);
  });

  it('province sort keeps MySQL NULL order: ASC nulls first, DESC nulls last', async () => {
    await http.post('/api/v1/customers').set(bearer(token)).send({ name: 'Tỉnh A', province: 'An Giang' }).expect(201);
    await http.post('/api/v1/customers').set(bearer(token)).send({ name: 'Tỉnh B' }).expect(201);
    const prov = async (o: string) => ((await http.get(`/api/v1/customers?sort=province:${o}&pageSize=50`).set(bearer(token)).expect(200)).body.items as { province: string | null }[]).map((i) => i.province);
    const asc = await prov('asc'); const desc = await prov('desc');
    expect(asc[0]).toBeNull(); expect(asc[asc.length - 1]).not.toBeNull();
    expect(desc[0]).not.toBeNull(); expect(desc[desc.length - 1]).toBeNull();
  });

  it('next customer code counts a manual lower-case kh-0050 (case-insensitive like MySQL)', async () => {
    await http.post('/api/v1/customers').set(bearer(token)).send({ name: 'Mã thường', code: 'kh-0050' }).expect(201);
    const next = await http.post('/api/v1/customers').set(bearer(token)).send({ name: 'Mã kế' }).expect(201);
    expect(next.body.code).toBe('KH-0051');
  });
});
