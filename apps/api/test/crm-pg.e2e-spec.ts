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
});
