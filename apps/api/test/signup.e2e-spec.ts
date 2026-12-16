import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module';
import { setupApp } from '../src/app.setup';
import { loadEnv } from '../src/config/env';
import { runSeed } from '../src/database/seeds/seed';
import { Organization } from '../src/database/entities/organization.entity';

loadEnv();
let app: INestApplication;
let http: ReturnType<typeof request>;
const auth = (t: string) => ({ Authorization: `Bearer ${t}` });
const uniq = () => `T${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`.toUpperCase();
const body = (code: string, over: Record<string, unknown> = {}) => ({
  organizationName: 'Công ty Thử nghiệm', organizationCode: code, fullName: 'Chủ Thử', email: 'owner@thu.vn', password: 'matkhau123', ...over,
});
const cookieOf = (res: request.Response): string =>
  ([] as string[]).concat(res.headers['set-cookie'] ?? []).find((c) => c.startsWith('dt_refresh='))!.split(';')[0];
const created: string[] = [];

beforeAll(async () => {
  process.env.AUTH_THROTTLE_LIMIT = '1000';
  const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
  app = mod.createNestApplication();
  setupApp(app);
  await app.init();
  await app.listen(0, '127.0.0.1'); // #112: loopback-only, see test/env.ts
  await runSeed(app.get(DataSource));
  http = request(app.getHttpServer());
});
afterAll(async () => {
  const ds = app.get(DataSource);
  for (const code of created) await ds.query('DELETE FROM organizations WHERE code = $1', [code]).catch(() => undefined);
  await app.close();
});

describe('signup', () => {
  it('creates org + OWNER, logs in immediately, me/refresh work, dashboard is empty and isolated', async () => {
    const code = uniq(); created.push(code);
    const res = await http.post('/api/v1/auth/signup').send(body(code)).expect(201);
    expect(res.body.user).toMatchObject({ organizationCode: code, role: 'OWNER', email: 'owner@thu.vn' });
    expect(res.body.user.permissions).toContain('system:jobs');
    const t = res.body.accessToken as string;
    await http.get('/api/v1/auth/me').set(auth(t)).expect(200);
    const ref = await http.post('/api/v1/auth/refresh').set('Cookie', cookieOf(res)).expect(200);
    expect(ref.body.user.organizationCode).toBe(code);
    const login = await http.post('/api/v1/auth/login').send({ organizationCode: code, email: 'owner@thu.vn', password: 'matkhau123' }).expect(200);
    expect(login.body.user.role).toBe('OWNER');

    const d = (await http.get('/api/v1/dashboard').set(auth(t)).expect(200)).body;
    expect(d.simulated).toBe(false);
    expect(d.kpis).toEqual({ customers: 0, plants: 0, capacityMwp: 0, openIncidents: 0 });
    expect(d.production).toEqual([]);
    expect(d.recentAlerts).toEqual([]);
    expect(d.aiSuggestion).toBeNull();
    // cannot see DTSOLAR demo data
    expect(JSON.stringify(d)).not.toContain('Long An');
    const cs = (await http.get('/api/v1/customers').set(auth(t)).expect(200)).body;
    expect(cs).toMatchObject({ items: [], total: 0, summary: { total: 0, enterprise: 0, active: 0 } });
  });

  it('seeds all four default roles for the new org', async () => {
    const code = uniq(); created.push(code);
    await http.post('/api/v1/auth/signup').send(body(code)).expect(201);
    const org = await app.get(DataSource).getRepository(Organization).findOneByOrFail({ code });
    const rows = await app.get(DataSource).query('SELECT code FROM roles WHERE organization_id = $1 ORDER BY code', [org.id]);
    expect(rows.map((r: { code: string }) => r.code)).toEqual(['MANAGER', 'OWNER', 'TECHNICIAN', 'VIEWER']);
  });

  it('normalizes code (upper) and email (lower); duplicate code → 409 in any case', async () => {
    const code = uniq(); created.push(code);
    const res = await http.post('/api/v1/auth/signup').send(body(` ${code.toLowerCase()} `, { email: '  Owner@Thu.VN ' })).expect(201);
    expect(res.body.user.organizationCode).toBe(code);
    expect(res.body.user.email).toBe('owner@thu.vn');
    const dup = await http.post('/api/v1/auth/signup').send(body(code.toLowerCase())).expect(409);
    expect(dup.body).toMatchObject({ statusCode: 409, message: expect.stringContaining('đã tồn tại') });
    await http.post('/api/v1/auth/signup').send(body('dtsolar')).expect(409);
  });

  it.each([
    ['short password', { password: 'abc1234' }],
    ['bad email', { email: 'nope' }],
    ['code too short', { organizationCode: 'A' }],
    ['code bad chars', { organizationCode: 'AB CD!' }],
    ['code too long', { organizationCode: 'A'.repeat(33) }],
    ['multibyte password over 72 bytes', { password: 'ắ'.repeat(25) }],
    ['empty name', { organizationName: '  ' }],
    ['empty full name', { fullName: '' }],
  ])('rejects %s with 400 envelope', async (_n, over) => {
    const res = await http.post('/api/v1/auth/signup').send(body(uniq(), over)).expect(400);
    expect(res.body).toMatchObject({ statusCode: 400 });
    expect(res.body.message).toBeTruthy();
  });
});

describe('DTSOLAR dashboard', () => {
  it('returns simulated data with the real seeded fixture alert', async () => {
    const l = await http.post('/api/v1/auth/login').send({ organizationCode: 'DTSOLAR', email: 'admin@dtsolar.vn', password: 'demo123' }).expect(200);
    const d = (await http.get('/api/v1/dashboard').set(auth(l.body.accessToken)).expect(200)).body;
    expect(d.simulated).toBe(true);
    expect(d.kpis.plants).toBeGreaterThan(0);
    expect(d.aiSuggestion).toMatchObject({ alertId: expect.stringMatching(/^\d+$/), fixtureKey: 'alert-la1-output-drop' });
  });
});

describe('reserved codes and demo flag', () => {
  it('reserved codes return 409 (case-insensitive)', async () => {
    for (const c of ['dtsolar', 'Admin', 'DEMO2', 'root']) await http.post('/api/v1/auth/signup').send(body(c)).expect(409);
  });

  it('a signed-up org never gets is_demo, even through a lookalike claim', async () => {
    const code = uniq(); created.push(code);
    const res = await http.post('/api/v1/auth/signup').send(body(code, { isDemo: true })).expect(201);
    const [row] = await app.get(DataSource).query('SELECT is_demo FROM organizations WHERE code = $1', [code]);
    expect(Number(row.is_demo)).toBe(0);
    const d = (await http.get('/api/v1/dashboard').set(auth(res.body.accessToken)).expect(200)).body;
    expect(d.simulated).toBe(false);
  });

  it('seed refuses to add demo users into a non-demo org holding a seed code', async () => {
    const ds = app.get(DataSource);
    await ds.query("UPDATE organizations SET is_demo = false WHERE code = 'DEMO2'");
    try {
      await expect(runSeed(ds)).rejects.toThrow(/Seed refused/);
    } finally {
      await ds.query("UPDATE organizations SET is_demo = true WHERE code = 'DEMO2'");
    }
    await runSeed(ds);
  });

  it('DTSOLAR is flagged is_demo', async () => {
    const [row] = await app.get(DataSource).query("SELECT is_demo FROM organizations WHERE code = 'DTSOLAR'");
    expect(Number(row.is_demo)).toBe(1);
  });
});
