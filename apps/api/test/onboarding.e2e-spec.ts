import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import * as bcrypt from 'bcryptjs';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { OnboardingItemKey, RoleCode, type OnboardingDto } from '@dt/shared';
import { AppModule } from '../src/app.module';
import { setupApp } from '../src/app.setup';
import { loadEnv } from '../src/config/env';
import { runSeed } from '../src/database/seeds/seed';
import { bearer, loginToken } from './helpers';

loadEnv();
let app: INestApplication;
let http: ReturnType<typeof request>;
let ds: DataSource;
const created: string[] = [];
const uniq = () => `OB${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`.toUpperCase();
const serial = () => `SN-${Math.random().toString(36).slice(2, 10)}`.toUpperCase();
const K = OnboardingItemKey;

interface Tenant { token: string; code: string; org: string }
async function signup(): Promise<Tenant> {
  const code = uniq(); created.push(code);
  const res = await http.post('/api/v1/auth/signup').send({ organizationName: 'Công ty hướng dẫn', organizationCode: code, fullName: 'Chủ', email: 'o@ob.vn', password: 'matkhau123' }).expect(201);
  const org = String((await ds.query('SELECT id FROM organizations WHERE code = $1', [code]))[0].id);
  return { token: res.body.accessToken, code, org };
}
const mkCustomer = async (t: Tenant) => (await http.post('/api/v1/customers').set(bearer(t.token)).send({ name: 'KH', contactName: 'Anh Ba', phone: '0901234567' }).expect(201)).body.id as string;
const mkSite = async (t: Tenant, customerId: string, over: object = {}) =>
  (await http.post('/api/v1/sites').set(bearer(t.token)).send({
    customerId, name: `Site ${uniq()}`, capacityKwp: 100, connectorVendor: 'growatt',
    devices: [{ type: 'inverter', vendor: 'growatt', serial: serial(), ratedKw: 100 }], ...over,
  }).expect(201)).body as { id: string };
async function mkUser(t: Tenant, role: RoleCode): Promise<string> {
  const email = `${role.toLowerCase()}-${Math.random().toString(36).slice(2, 8)}@ob.vn`;
  const [r] = await ds.query('SELECT id FROM roles WHERE organization_id = $1 AND code = $2', [t.org, role]);
  await ds.query('INSERT INTO users (organization_id, email, password_hash, full_name, role_id, is_active) VALUES ($1, $2, $3, $4, $5, true)', [t.org, email, await bcrypt.hash('demo123', 4), email, r.id]);
  return loginToken(app, t.code, email);
}
const get = async (t: string) => (await http.get('/api/v1/onboarding').set(bearer(t)).expect(200)).body as OnboardingDto;
const patch = async (t: string, body: object) => (await http.patch('/api/v1/onboarding').set(bearer(t)).send(body).expect(200)).body as OnboardingDto;
const item = (d: OnboardingDto, k: OnboardingItemKey) => d.checklist.items.find((i) => i.key === k);

beforeAll(async () => {
  process.env.AUTH_THROTTLE_LIMIT = '1000';
  const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
  app = mod.createNestApplication();
  setupApp(app);
  await app.listen(0, '127.0.0.1');
  ds = app.get(DataSource);
  await runSeed(ds);
  http = request(app.getHttpServer());
});
afterAll(async () => {
  for (const code of created) await ds.query('DELETE FROM organizations WHERE code = $1', [code]).catch(() => undefined);
  await app.close();
});

describe('onboarding', () => {
  it('requires authentication', async () => {
    await http.get('/api/v1/onboarding').expect(401);
    await http.post('/api/v1/onboarding/events').send({ event: 'monitoring_viewed' }).expect(401);
  });

  it('a new signup is pending + auto-start, 0 done; real data flips items; sticky doneAt', async () => {
    const t = await signup();
    const fresh = await get(t.token);
    console.log('FRESH-SIGNUP', JSON.stringify(fresh));
    expect(fresh.tour).toEqual({ status: 'pending', step: 0, shouldAutoStart: true });
    expect(fresh.checklist).toMatchObject({ dismissed: false, done: 0, total: 5 });
    expect(fresh.checklist.items.map((i) => i.key)).toEqual([K.CREATE_CUSTOMER, K.ADD_SITE, K.VIEW_MONITORING, K.TRY_AI_ANALYSIS, K.CREATE_TICKET]);
    expect(fresh.checklist.items.every((i) => !i.done && i.doneAt === null)).toBe(true);
    expect(await ds.query('SELECT COUNT(*) n FROM onboarding_progress WHERE organization_id = $1', [t.org])).toEqual([{ n: '1' }]); // lazily one row

    const customerId = await mkCustomer(t);
    const afterCustomer = await get(t.token);
    expect(item(afterCustomer, K.CREATE_CUSTOMER)).toMatchObject({ done: true });
    const stamp = item(afterCustomer, K.CREATE_CUSTOMER)!.doneAt;
    expect(stamp).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect(afterCustomer.checklist.done).toBe(1);
    expect(item(afterCustomer, K.ADD_SITE)!.done).toBe(false);

    // a site without a connector does not count
    const bare = await mkSite(t, customerId);
    await ds.query('UPDATE sites SET connector_vendor = NULL WHERE id = $1', [bare.id]);
    expect(item(await get(t.token), K.ADD_SITE)!.done).toBe(false);
    // the normal add-site form request: connector vendor, no device rows (inverter details are optional)
    const site = await mkSite(t, customerId, { devices: undefined });
    expect((await ds.query('SELECT COUNT(*) n FROM devices WHERE site_id = $1', [site.id]))[0].n).toBe('0');
    expect(item(await get(t.token), K.ADD_SITE)!.done).toBe(true);

    expect(item(await get(t.token), K.CREATE_TICKET)!.done).toBe(false);
    await http.post('/api/v1/tickets').set(bearer(t.token)).send({ siteId: site.id, title: 'Kiểm tra inverter' }).expect(201);
    expect(item(await get(t.token), K.CREATE_TICKET)!.done).toBe(true);

    // monitoring event: idempotent, flips view_monitoring
    expect(item(await get(t.token), K.VIEW_MONITORING)!.done).toBe(false);
    await http.post('/api/v1/onboarding/events').set(bearer(t.token)).send({ event: 'monitoring_viewed' }).expect(204);
    const first = (await ds.query('SELECT events FROM onboarding_progress WHERE organization_id = $1', [t.org]))[0].events;
    await http.post('/api/v1/onboarding/events').set(bearer(t.token)).send({ event: 'monitoring_viewed' }).expect(204);
    const second = (await ds.query('SELECT events FROM onboarding_progress WHERE organization_id = $1', [t.org]))[0].events;
    expect(second).toEqual(first);
    expect(item(await get(t.token), K.VIEW_MONITORING)!.done).toBe(true);
    await http.post('/api/v1/onboarding/events').set(bearer(t.token)).send({ event: 'nope' }).expect(400);

    // sticky: deleting the data does not regress the tick or move its stamp
    await ds.query('UPDATE customers SET deleted_at = now() WHERE organization_id = $1', [t.org]);
    const after = await get(t.token);
    expect(item(after, K.CREATE_CUSTOMER)).toMatchObject({ done: true, doneAt: stamp });
    expect(after.checklist.done).toBe(4);
  });

  it('soft-deleted data never counts, and TRY_AI_ANALYSIS follows alert_analyses of the org', async () => {
    const t = await signup();
    const c = await mkCustomer(t);
    await ds.query('UPDATE customers SET deleted_at = now() WHERE id = $1', [c]);
    expect(item(await get(t.token), K.CREATE_CUSTOMER)!.done).toBe(false);
    const c2 = await mkCustomer(t);
    const site = await mkSite(t, c2);
    await ds.query('UPDATE sites SET deleted_at = now() WHERE id = $1', [site.id]);
    expect(item(await get(t.token), K.ADD_SITE)!.done).toBe(false);
    expect(item(await get(t.token), K.TRY_AI_ANALYSIS)!.done).toBe(false);
    const live = await mkSite(t, c2);
    const r = (await http.post(`/api/v1/sites/${live.id}/detect`).set(bearer(t.token)).expect(200)).body;
    const alertId = r.created?.[0]?.id;
    if (alertId) {
      await http.post(`/api/v1/alerts/${alertId}/analysis`).set(bearer(t.token)).expect(200);
      expect(item(await get(t.token), K.TRY_AI_ANALYSIS)!.done).toBe(true);
    }
  });

  it('PATCH skip/complete/dismiss/reset persist; validation; demo user never auto-starts', async () => {
    const demo = await loginToken(app, 'DTSOLAR', 'admin@dtsolar.vn');
    await patch(demo, { reset: true });
    const d0 = await get(demo);
    expect(d0.tour.status).toBe('pending');
    expect(d0.tour.shouldAutoStart).toBe(false);
    expect((await patch(demo, { tour: { status: 'in_progress', step: 3 } })).tour).toEqual({ status: 'in_progress', step: 3, shouldAutoStart: false });
    expect((await get(demo)).tour.step).toBe(3);

    const t = await signup();
    expect((await patch(t.token, { tour: { status: 'in_progress', step: 2 } })).tour).toEqual({ status: 'in_progress', step: 2, shouldAutoStart: true });
    expect((await get(t.token)).tour.step).toBe(2);
    expect((await patch(t.token, { tour: { status: 'skipped' } })).tour).toEqual({ status: 'skipped', step: 2, shouldAutoStart: false });
    expect((await patch(t.token, { tour: { status: 'completed', step: 7 } })).tour).toEqual({ status: 'completed', step: 7, shouldAutoStart: false });
    expect((await patch(t.token, { checklistDismissed: true })).checklist.dismissed).toBe(true);
    const persisted = await get(t.token);
    expect(persisted).toMatchObject({ tour: { status: 'completed', step: 7 }, checklist: { dismissed: true } });
    const reset = await patch(t.token, { reset: true });
    expect(reset).toMatchObject({ tour: { status: 'pending', step: 0, shouldAutoStart: true }, checklist: { dismissed: false } });

    await http.patch('/api/v1/onboarding').set(bearer(t.token)).send({ tour: { status: 'bogus' } }).expect(400);
    await http.patch('/api/v1/onboarding').set(bearer(t.token)).send({ tour: { status: 'pending', step: 99 } }).expect(400);
    await http.patch('/api/v1/onboarding').set(bearer(t.token)).send({ checklistDismissed: 'yes' }).expect(400);
    // ids in the body are stripped by the whitelist: the row stays the caller's own
    await http.patch('/api/v1/onboarding').set(bearer(t.token)).send({ organizationId: '1', userId: '1', checklistDismissed: true }).expect(200);
    expect(await ds.query('SELECT COUNT(*) n FROM onboarding_progress WHERE organization_id = $1', [t.org])).toEqual([{ n: '1' }]);
  });

  it('VIEWER only sees items it can do; progress is per user', async () => {
    const t = await signup();
    const viewer = await mkUser(t, RoleCode.VIEWER);
    const v = await get(viewer);
    expect(v.checklist.items.map((i) => i.key)).toEqual([K.VIEW_MONITORING]);
    expect(v.checklist.total).toBe(1);
    expect(v.tour.shouldAutoStart).toBe(true);
    await patch(viewer, { tour: { status: 'skipped' } });
    expect((await get(t.token)).tour.status).toBe('pending'); // owner unaffected
    await http.post('/api/v1/onboarding/events').set(bearer(viewer)).send({ event: 'monitoring_viewed' }).expect(204);
    expect((await get(viewer)).checklist).toMatchObject({ done: 1, total: 1 });
    expect(item(await get(t.token), K.VIEW_MONITORING)!.done).toBe(false); // event is per user
  });

  it('another org never sees this org\'s progress or counts', async () => {
    const a = await signup();
    const b = await signup();
    await mkSite(a, await mkCustomer(a));
    await patch(a.token, { tour: { status: 'completed', step: 7 }, checklistDismissed: true });
    const db = await get(b.token);
    expect(db.tour.status).toBe('pending');
    expect(db.checklist).toMatchObject({ dismissed: false, done: 0 });
    const da = await get(a.token);
    expect(da.checklist.done).toBe(2);
  });

  it('migration backfill: existing non-demo users are skipped, demo users are not', async () => {
    const t = await signup();
    await ds.query('DELETE FROM onboarding_progress WHERE organization_id = $1', [t.org]); // as if the user predates the feature
    // same statement as the original CreateOnboardingProgress backfill (MySQL), in PG syntax, scoped to this org
    await ds.query(`INSERT INTO "onboarding_progress" ("organization_id", "user_id", "tour_status") SELECT u."organization_id", u."id", 'skipped' FROM "users" u JOIN "organizations" o ON o."id" = u."organization_id" WHERE o."is_demo" = false AND u."deleted_at" IS NULL AND u."organization_id" = $1 AND NOT EXISTS (SELECT 1 FROM "onboarding_progress" p WHERE p."organization_id" = u."organization_id" AND p."user_id" = u."id")`, [t.org]);
    const d = await get(t.token);
    expect(d.tour).toEqual({ status: 'skipped', step: 0, shouldAutoStart: false });
  });
});
