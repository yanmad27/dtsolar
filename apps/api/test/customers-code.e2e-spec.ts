import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module';
import { setupApp } from '../src/app.setup';
import { loadEnv } from '../src/config/env';
import { bearer } from './helpers';

loadEnv();
let app: INestApplication;
let http: ReturnType<typeof request>;
let ds: DataSource;
const orgCodes: string[] = [];

beforeAll(async () => {
  const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
  app = mod.createNestApplication();
  setupApp(app);
  await app.init();
  await app.listen(0, '127.0.0.1');
  ds = app.get(DataSource);
  http = request(app.getHttpServer());
});
afterAll(async () => {
  for (const code of orgCodes) {
    const w = '(SELECT id FROM organizations WHERE code = $1)';
    await ds.query(`DELETE FROM customers WHERE organization_id = ${w}`, [code]).catch(() => undefined);
    await ds.query('DELETE FROM organizations WHERE code = $1', [code]).catch(() => undefined);
  }
  await app.close();
});

async function signup(): Promise<string> {
  const code = `C${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`.toUpperCase();
  orgCodes.push(code);
  const res = await http.post('/api/v1/auth/signup').send({ organizationName: 'Công ty KH', organizationCode: code, fullName: 'Chủ', email: 'o@kh.vn', password: 'matkhau123' }).expect(201);
  return res.body.accessToken as string;
}
const create = (t: string, body: Record<string, unknown> = {}) => http.post('/api/v1/customers').set(bearer(t)).send({ name: 'KH thử', ...body });

describe('customer code generation', () => {
  it('create → soft delete → create never reuses or collides', async () => {
    const t = await signup();
    const a = await create(t).expect(201);
    const b = await create(t).expect(201);
    await http.delete(`/api/v1/customers/${b.body.id}`).set(bearer(t)).expect(204);
    const c = await create(t).expect(201);
    expect([a.body.code, b.body.code, c.body.code]).toEqual(['KH-0001', 'KH-0002', 'KH-0003']);
  });
  it('a manual or hard-deleted code cannot make the next code collide', async () => {
    const t = await signup();
    await create(t, { code: 'KH-0005' }).expect(201);
    const next = await create(t).expect(201);
    expect(next.body.code).toBe('KH-0006');
  });
  it('concurrent creates all succeed with distinct codes', async () => {
    const t = await signup();
    const res = await Promise.all(Array.from({ length: 6 }, () => create(t)));
    expect(res.map((r) => r.status)).toEqual(Array(6).fill(201));
    const codes = res.map((r) => r.body.code as string);
    expect(new Set(codes).size).toBe(6);
  });
});
