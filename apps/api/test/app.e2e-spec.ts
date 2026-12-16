import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module';
import { setupApp } from '../src/app.setup';
import { loadEnv } from '../src/config/env';
import * as bcrypt from 'bcryptjs';
import { runSeed } from '../src/database/seeds/seed';
import { generateSite } from '../src/modules/telemetry/telemetry.generator';
import { Organization } from '../src/database/entities/organization.entity';
import { Role } from '../src/database/entities/role.entity';
import { User } from '../src/database/entities/user.entity';

/** Runs against the docker PostgreSQL/Redis (`npm run db:up && npm run db:migrate`). */
loadEnv();
let app: INestApplication;
let http: ReturnType<typeof request>;

const cookieOf = (res: request.Response): string => {
  const raw = ([] as string[]).concat(res.headers['set-cookie'] ?? []).find((c) => c.startsWith('dt_refresh='));
  if (!raw) throw new Error('no dt_refresh cookie');
  return raw.split(';')[0];
};
const login = (organizationCode: string, email: string, password = 'demo123') =>
  http.post('/api/v1/auth/login').send({ organizationCode, email, password });
const tokenOf = async (org: string, email: string) => (await login(org, email)).body.accessToken as string;
const auth = (t: string) => ({ Authorization: `Bearer ${t}` });

beforeAll(async () => {
  process.env.AUTH_REFRESH_GRACE_SECONDS = '0'; // strict replay semantics; grace is covered by auth-grace.e2e-spec.ts
  const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
  app = mod.createNestApplication();
  setupApp(app);
  await app.init();
  await app.listen(0, '127.0.0.1'); // #112: loopback-only, see test/env.ts
  await runSeed(app.get(DataSource));
  http = request(app.getHttpServer());
});
afterAll(async () => { await app.close(); });

describe('auth', () => {
  it('login ok sets refresh cookie and returns UserDto', async () => {
    const res = await login('DTSOLAR', 'admin@dtsolar.vn').expect(200);
    expect(res.body.accessToken).toEqual(expect.any(String));
    expect(res.body.expiresIn).toBeGreaterThan(0);
    expect(res.body.user).toMatchObject({ organizationCode: 'DTSOLAR', email: 'admin@dtsolar.vn', role: 'OWNER' });
    expect(typeof res.body.user.id).toBe('string');
    const raw = ([] as string[]).concat(res.headers['set-cookie']).find((c) => c.startsWith('dt_refresh='))!;
    expect(raw).toMatch(/HttpOnly/i);
    expect(raw).toMatch(/Path=\/api\/v1\/auth/);
  });

  it('login bad password / unknown org -> 401 envelope', async () => {
    const r = await login('DTSOLAR', 'admin@dtsolar.vn', 'sai-mat-khau').expect(401);
    expect(r.body).toMatchObject({ statusCode: 401, error: 'Unauthorized', message: expect.any(String) });
    await login('NOPE', 'admin@dtsolar.vn').expect(401);
  });

  it('login with invalid body -> 400 with details', async () => {
    const r = await http.post('/api/v1/auth/login').send({}).expect(400);
    expect(r.body.statusCode).toBe(400);
    expect(Array.isArray(r.body.details)).toBe(true);
  });

  it('refresh rotates; replaying the old token is rejected and revokes the family', async () => {
    const l = await login('DTSOLAR', 'admin@dtsolar.vn').expect(200);
    const c1 = cookieOf(l);
    const r1 = await http.post('/api/v1/auth/refresh').set('Cookie', c1).expect(200);
    const c2 = cookieOf(r1);
    expect(c2).not.toBe(c1);
    expect(r1.body.accessToken).toEqual(expect.any(String));
    // replay of the rotated token
    await http.post('/api/v1/auth/refresh').set('Cookie', c1).expect(401);
    // family revoked: the newest token no longer works either
    await http.post('/api/v1/auth/refresh').set('Cookie', c2).expect(401);
  });

  it('refresh without cookie -> 401', async () => {
    await http.post('/api/v1/auth/refresh').expect(401);
  });

  it('logout revokes the family and returns 204', async () => {
    const c = cookieOf(await login('DTSOLAR', 'admin@dtsolar.vn').expect(200));
    await http.post('/api/v1/auth/logout').set('Cookie', c).expect(204);
    await http.post('/api/v1/auth/refresh').set('Cookie', c).expect(401);
  });

  it('GET /auth/me needs a bearer token', async () => {
    await http.get('/api/v1/auth/me').expect(401);
    const t = await tokenOf('DTSOLAR', 'admin@dtsolar.vn');
    const r = await http.get('/api/v1/auth/me').set(auth(t)).expect(200);
    expect(r.body).toMatchObject({ email: 'admin@dtsolar.vn', organizationName: 'Công ty DTSOLAR', role: 'OWNER' });
    expect(r.body.permissions).toContain('users:read');
  });
});

describe('tenancy and RBAC', () => {
  it('lists only users of the caller organization', async () => {
    const t2 = await tokenOf('DEMO2', 'admin@demo2.vn');
    const r = await http.get('/api/v1/users').set(auth(t2)).expect(200);
    expect(r.body.map((u: { email: string }) => u.email)).toEqual(['admin@demo2.vn']);
  });

  it('DEMO2 cannot read a DTSOLAR user by id (404)', async () => {
    const t1 = await tokenOf('DTSOLAR', 'admin@dtsolar.vn');
    const dtId = (await http.get('/api/v1/auth/me').set(auth(t1))).body.id as string;
    await http.get(`/api/v1/users/${dtId}`).set(auth(t1)).expect(200);
    const t2 = await tokenOf('DEMO2', 'admin@demo2.vn');
    await http.get(`/api/v1/users/${dtId}`).set(auth(t2)).expect(404);
  });

  it('DEMO2 gets 404 on DTSOLAR alert analysis and an empty (non-demo) dashboard', async () => {
    const t2 = await tokenOf('DEMO2', 'admin@demo2.vn');
    await http.post('/api/v1/alerts/alert-la1-output-drop/analysis').set(auth(t2)).expect(404);
    const dash = await http.get('/api/v1/dashboard').set(auth(t2)).expect(200);
    expect(dash.body).toMatchObject({ simulated: false, aiSuggestion: null, kpis: { plants: 0, customers: 0 } });
  });

  it('missing permission -> 403 (VIEWER cannot read users or analyze alerts)', async () => {
    const tv = await tokenOf('DTSOLAR', 'viewer@dtsolar.vn');
    const r = await http.get('/api/v1/users').set(auth(tv)).expect(403);
    expect(r.body).toMatchObject({ statusCode: 403, error: 'Forbidden' });
    await http.post('/api/v1/alerts/alert-la1-output-drop/analysis').set(auth(tv)).expect(403);
    await http.get('/api/v1/dashboard').set(auth(tv)).expect(200);
  });

  it('an organizationId in the query is ignored (tenant only from JWT)', async () => {
    const t2 = await tokenOf('DEMO2', 'admin@demo2.vn');
    const r = await http.get('/api/v1/users?organizationId=1').set(auth(t2)).expect(200);
    expect(r.body).toHaveLength(1);
  });
});

describe('health, dashboard, AI', () => {
  it('GET /health is public and reports db + redis', async () => {
    const r = await http.get('/api/v1/health').expect(200);
    expect(r.body).toMatchObject({ status: 'ok', db: 'up', redis: 'up', realtime: expect.stringMatching(/^(ok|degraded)$/) });
  });

  it('dashboard is flagged simulated', async () => {
    const t = await tokenOf('DTSOLAR', 'admin@dtsolar.vn');
    const r = await http.get('/api/v1/dashboard').set(auth(t)).expect(200);
    expect(r.body.simulated).toBe(true);
    expect(r.body.kpis.plants).toBe(158);
    // DTSOLAR lives on its fixed demo clock: window 14-20/01/2025 (20/01 is partial at 12:45), so 6..7 production days
    const days = (r.body.production as { date: string }[]).map((d) => d.date);
    expect(days.length).toBeGreaterThanOrEqual(6);
    expect(days.length).toBeLessThanOrEqual(7);
    expect(days.every((d) => d >= '2025-01-14' && d <= '2025-01-20')).toBe(true);
    expect(r.body.totalEnergyMwh).toBeGreaterThan(0);
  });

  it('an org WITHOUT demo_now with seeded telemetry still gets 6..7 production days', async () => {
    const ds = app.get(DataSource);
    const code = `PD${Date.now().toString(36)}`.toUpperCase();
    const org = async () => String((await ds.query('SELECT id FROM organizations WHERE code = $1', [code]))[0].id);
    try {
      const t = (await http.post('/api/v1/auth/signup').send({ organizationName: 'Công ty PD', organizationCode: code, fullName: 'Chủ', email: 'o@pd.vn', password: 'matkhau123' }).expect(201)).body.accessToken as string;
      const customer = (await http.post('/api/v1/customers').set(auth(t)).send({ name: 'KH pd' }).expect(201)).body.id as string;
      const site = (await http.post('/api/v1/sites').set(auth(t)).send({ customerId: customer, name: 'Site pd', capacityKwp: 300, connectorVendor: 'growatt',
        devices: [{ type: 'inverter', vendor: 'growatt', serial: `PD-${code}`, ratedKw: 100 }] }).expect(201)).body.id as string;
      await generateSite(ds, await org(), site, { now: new Date() });
      const days = ((await http.get('/api/v1/dashboard').set(auth(t)).expect(200)).body.production as { date: string }[]).map((d) => d.date);
      // 7-day window; the newest day may be missing right after the Vietnam-day rollover, so 6..7
      expect(days.length).toBeGreaterThanOrEqual(6);
      expect(days.length).toBeLessThanOrEqual(7);
      expect([...days].sort()).toEqual(days);
      expect(new Set(days).size).toBe(days.length);
    } finally {
      for (const tbl of ['telemetry_samples', 'site_weather_samples', 'telemetry_daily', 'telemetry_device_daily', 'site_simulations', 'devices', 'sites', 'customers']) {
        await ds.query(`DELETE FROM ${tbl} WHERE organization_id = (SELECT id FROM organizations WHERE code = $1)`, [code]).catch(() => undefined);
      }
    }
  });

  it('the stub AI handler is replaced by the real alerts API (docs: Alerts & analysis): fixture keys are not ids', async () => {
    const t = await tokenOf('DTSOLAR', 'admin@dtsolar.vn');
    await http.post('/api/v1/alerts/alert-la1-output-drop/analysis').set(auth(t)).expect(404);
    await http.post('/api/v1/alerts/unknown/analysis').set(auth(t)).expect(404);
  });
});

describe('refresh family race safety', () => {
  const orphans = () => app.get(DataSource).query(
    `SELECT COUNT(*) AS n FROM refresh_tokens t JOIN refresh_token_families f ON f.id = t.family_id
     WHERE f.revoked_at IS NOT NULL AND t.revoked_at IS NULL`,
  ).then((r: { n: string }[]) => Number(r[0].n));

  it('concurrent rotation vs logout/replay never leaves a live token in a revoked family', async () => {
    for (let i = 0; i < 12; i++) {
      const c = cookieOf(await login('DTSOLAR', 'admin@dtsolar.vn').expect(200));
      const calls = [
        http.post('/api/v1/auth/refresh').set('Cookie', c),
        http.post('/api/v1/auth/logout').set('Cookie', c),
        http.post('/api/v1/auth/refresh').set('Cookie', c),
        http.post('/api/v1/auth/logout').set('Cookie', c),
      ];
      const res = await Promise.all(calls.map((r) => r.then((x) => x)));
      // a logout always ends the session: whatever refresh won, its new token must be dead
      const fresh = res.filter((r) => r.status === 200).map(cookieOf);
      for (const f of fresh) await http.post('/api/v1/auth/refresh').set('Cookie', f).expect(401);
      expect(await orphans()).toBe(0);
    }
  });

  it('two concurrent refreshes with the same token: at most one wins, family ends revoked', async () => {
    for (let i = 0; i < 8; i++) {
      const c = cookieOf(await login('DTSOLAR', 'admin@dtsolar.vn').expect(200));
      const res = await Promise.all([1, 2].map(() => http.post('/api/v1/auth/refresh').set('Cookie', c).then((x) => x)));
      expect(res.filter((r) => r.status === 200).length).toBeLessThanOrEqual(1);
      expect(await orphans()).toBe(0);
    }
  });
});

describe('user without an active role', () => {
  it('login/refresh -> 401 and users list does not crash', async () => {
    const ds = app.get(DataSource);
    const org = await ds.getRepository(Organization).findOneByOrFail({ code: 'DEMO2' });
    await ds.getRepository(User).delete({ organizationId: org.id, email: 'norole@demo2.vn' });
    await ds.getRepository(Role).delete({ organizationId: org.id, code: 'TMP' });
    const role = await ds.getRepository(Role).save(ds.getRepository(Role).create({ organizationId: org.id, code: 'TMP', name: 'Tạm', permissions: [] }));
    await ds.getRepository(User).save(ds.getRepository(User).create({
      organizationId: org.id, email: 'norole@demo2.vn', fullName: 'Không vai trò', roleId: role.id,
      passwordHash: await bcrypt.hash('demo123', 4), isActive: true,
    }));
    try {
      const cookie = cookieOf(await login('DEMO2', 'norole@demo2.vn').expect(200));
      await ds.getRepository(Role).softDelete({ id: role.id });
      await login('DEMO2', 'norole@demo2.vn').expect(401);
      await http.post('/api/v1/auth/refresh').set('Cookie', cookie).expect(401);
      const t = await tokenOf('DEMO2', 'admin@demo2.vn');
      const list = await http.get('/api/v1/users').set(auth(t)).expect(200);
      expect(list.body.map((u: { email: string }) => u.email)).toEqual(['admin@demo2.vn']);
    } finally {
      await ds.query('DELETE FROM refresh_tokens t USING users u WHERE u.id = t.user_id AND u.email = $1', ['norole@demo2.vn']);
      await ds.query('DELETE FROM refresh_token_families f USING users u WHERE u.id = f.user_id AND u.email = $1', ['norole@demo2.vn']);
      await ds.getRepository(User).delete({ organizationId: org.id, email: 'norole@demo2.vn' });
      await ds.getRepository(Role).delete({ id: role.id });
    }
  });
});
