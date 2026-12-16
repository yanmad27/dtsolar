import 'reflect-metadata';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { ROLE_PERMISSIONS, RoleCode, SITE_LIFECYCLE_STAGES } from '@dt/shared';
import { Organization } from '../src/database/entities/organization.entity';
import { Role } from '../src/database/entities/role.entity';
import { User } from '../src/database/entities/user.entity';
import { loadEnv } from '../src/config/env';
import { runSeed } from '../src/database/seeds/seed';
import { grantPermissions } from '../src/database/migrations/helpers/permissions';
import { CUSTOMER_JOURNEY_GRANTS } from '../src/database/migrations/1797600000001-CustomerJourneyPermissions';
import { bearer, loginToken } from './helpers';

loadEnv();
process.env.STORAGE_ROOT = mkdtempSync(join(tmpdir(), 'dt-journey-test-'));

let app: INestApplication;
let ds: DataSource;
// All fixtures live in two throwaway orgs (never in the seeded demo orgs: other specs count their sites). `dt` = the seeded DTSOLAR owner, read/seed checks only.
let owner: string, manager: string, tech: string, viewer: string, other: string, dt: string;
const orgIds: string[] = [];
let custom: (perms: string[]) => Promise<string>; // token of the OWNER user of org A with an arbitrary permission list
const NAMES = { OWNER: 'Chủ Một', MANAGER: 'Quản Lý Hai', TECHNICIAN: 'Kỹ Thuật Ba', VIEWER: 'Người Xem Bốn' } as const;
const api = () => request(app.getHttpServer());
const uniq = Math.random().toString(36).slice(2, 7);

const mkCustomer = async (token: string, name: string) => (await api().post('/api/v1/customers').set(bearer(token)).send({ name: `${name} ${uniq}` }).expect(201)).body.id as string;
const mkSite = async (token: string, customerId: string, name: string, extra: object = {}) =>
  (await api().post('/api/v1/sites').set(bearer(token)).send({ customerId, name: `${name} ${uniq}`, capacityKwp: 100, ...extra }).expect(201)).body as { id: string; lifecycleStage: string };

beforeAll(async () => {
  const { AppModule } = await import('../src/app.module');
  const { setupApp } = await import('../src/app.setup');
  const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
  app = mod.createNestApplication();
  setupApp(app);
  await app.init();
  await app.listen(0, '127.0.0.1');
  ds = app.get(DataSource);
  await runSeed(ds);
  const jwt = app.get(JwtService);
  const mkOrg = async (tag: string) => {
    const code = `JY${tag}${Date.now().toString(36)}`.toUpperCase();
    const org = await ds.getRepository(Organization).save({ code, name: code });
    orgIds.push(org.id);
    const out = {} as Record<RoleCode, string>;
    for (const role of Object.values(RoleCode)) {
      const r = await ds.getRepository(Role).save(ds.getRepository(Role).create({ organizationId: org.id, code: role, name: role, permissions: [...ROLE_PERMISSIONS[role]] } as never)) as unknown as Role;
      const u = await ds.getRepository(User).save(ds.getRepository(User).create({ organizationId: org.id, roleId: r.id, email: `${role.toLowerCase()}@${code.toLowerCase()}.test`, fullName: NAMES[role], passwordHash: 'x', isActive: true } as never)) as unknown as User;
      out[role] = await jwt.signAsync({ sub: u.id, org: org.id, orgCode: code, role, perms: ROLE_PERMISSIONS[role] });
    }
    return out;
  };
  const a = await mkOrg('A');
  const ownerRow = (await ds.query('SELECT id, organization_id AS org FROM users WHERE organization_id = ? AND email LIKE ?', [orgIds[0], 'owner@%'])) as { id: string; org: string }[];
  custom = (perms) => jwt.signAsync({ sub: ownerRow[0].id, org: ownerRow[0].org, orgCode: 'JYA', role: 'VIEWER', perms });
  ({ OWNER: owner, MANAGER: manager, TECHNICIAN: tech, VIEWER: viewer } = a);
  other = (await mkOrg('B')).OWNER;
  dt = await loginToken(app, 'DTSOLAR', 'admin@dtsolar.vn');
});
afterAll(async () => {
  // Remove throwaway orgs: repeat over every tenant table until FK order is satisfied.
  const tables = ((await ds.query("SELECT DISTINCT TABLE_NAME t FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND COLUMN_NAME = 'organization_id'")) as { t: string }[]).map((r) => r.t);
  for (const id of orgIds) {
    for (let pass = 0; pass < 6; pass++) {
      for (const t of tables) await ds.query(`DELETE FROM \`${t}\` WHERE organization_id = ?`, [id]).catch(() => null);
      await ds.query('DELETE FROM organizations WHERE id = ?', [id]).catch(() => null);
    }
  }
  await ds.query("DELETE FROM customer_activities WHERE source = 'manual' AND note = 'manual after seed'");
  await app?.close();
});

describe('permissions in seeded roles', () => {
  it('registry grants and the additive migration agree', async () => {
    expect(ROLE_PERMISSIONS.OWNER).toEqual(expect.arrayContaining(['sites:stage_write', 'customers:activity_write']));
    expect(ROLE_PERMISSIONS.MANAGER).toEqual(expect.arrayContaining(['sites:stage_write', 'customers:activity_write']));
    expect(ROLE_PERMISSIONS.TECHNICIAN).toContain('customers:activity_write');
    expect(ROLE_PERMISSIONS.TECHNICIAN).not.toContain('sites:stage_write');
    expect(ROLE_PERMISSIONS.VIEWER).not.toContain('customers:activity_write');
    for (const [role, codes] of Object.entries(CUSTOMER_JOURNEY_GRANTS)) for (const c of codes) expect(ROLE_PERMISSIONS[role as RoleCode]).toContain(c);
    const rows = (await ds.query("SELECT r.code, r.permissions FROM roles r JOIN organizations o ON o.id = r.organization_id WHERE o.code = 'DTSOLAR'")) as { code: string; permissions: string[] | string }[];
    for (const r of rows) {
      const p: string[] = typeof r.permissions === 'string' ? JSON.parse(r.permissions) : r.permissions;
      for (const c of (CUSTOMER_JOURNEY_GRANTS as Record<string, string[]>)[r.code] ?? []) expect(p).toContain(c);
    }
  });
  it('grant migration appends to an existing role once (idempotent)', async () => {
    // DEMO2 MANAGER: strip the new codes, run the migration grants twice, then restore the original value.
    const sel = "SELECT r.id, r.permissions FROM roles r JOIN organizations o ON o.id = r.organization_id WHERE o.code = 'DEMO2' AND r.code = 'MANAGER'";
    const [orig] = (await ds.query(sel)) as { id: string; permissions: string[] | string }[];
    const origJson = typeof orig.permissions === 'string' ? orig.permissions : JSON.stringify(orig.permissions);
    const stripped = (JSON.parse(origJson) as string[]).filter((c) => !CUSTOMER_JOURNEY_GRANTS.MANAGER.includes(c));
    const qr = ds.createQueryRunner();
    try {
      await ds.query('UPDATE roles SET permissions = ? WHERE id = ?', [JSON.stringify(stripped), orig.id]);
      await grantPermissions(qr, CUSTOMER_JOURNEY_GRANTS); await grantPermissions(qr, CUSTOMER_JOURNEY_GRANTS);
      const [r] = (await ds.query(sel)) as { permissions: string[] | string }[];
      const p: string[] = typeof r.permissions === 'string' ? JSON.parse(r.permissions) : r.permissions;
      expect(p.filter((x) => x === 'sites:stage_write')).toHaveLength(1);
      expect(p.filter((x) => x === 'customers:activity_write')).toHaveLength(1);
      expect(p).toEqual(expect.arrayContaining(stripped));
    } finally {
      await ds.query('UPDATE roles SET permissions = ? WHERE id = ?', [origJson, orig.id]);
      await qr.release();
    }
  });
});

describe('stage transitions', () => {
  let customerId: string, siteId: string;
  beforeAll(async () => { customerId = await mkCustomer(owner, 'Stage KH'); siteId = (await mkSite(owner, customerId, 'Stage site', { lifecycleStage: 'tu_van' })).id; });

  it('401/403/404 guards', async () => {
    await api().post(`/api/v1/sites/${siteId}/stage-transitions`).send({ toStage: 'khao_sat' }).expect(401);
    await api().post(`/api/v1/sites/${siteId}/stage-transitions`).set(bearer(tech)).send({ toStage: 'khao_sat' }).expect(403);
    await api().post(`/api/v1/sites/${siteId}/stage-transitions`).set(bearer(viewer)).send({ toStage: 'khao_sat' }).expect(403);
    await api().post(`/api/v1/sites/${siteId}/stage-transitions`).set(bearer(other)).send({ toStage: 'khao_sat' }).expect(404);
    await api().get(`/api/v1/sites/${siteId}/stage-history`).set(bearer(other)).expect(404);
    await api().post('/api/v1/sites/999999999/stage-transitions').set(bearer(owner)).send({ toStage: 'khao_sat' }).expect(404);
    await api().post(`/api/v1/sites/${siteId}/stage-transitions`).set(bearer(owner)).send({ toStage: 'nope' }).expect(400);
    await api().post(`/api/v1/sites/${siteId}/stage-transitions`).set(bearer(owner)).send({ toStage: 'khao_sat', enteredAt: 'yesterday' }).expect(400);
    await api().post(`/api/v1/sites/${siteId}/stage-transitions`).set(bearer(owner)).send({ toStage: 'tu_van' }).expect(409); // already there
  });

  it('happy path: updates the site, records actor + history in order, feeds stageDates', async () => {
    const t1 = await api().post(`/api/v1/sites/${siteId}/stage-transitions`).set(bearer(manager)).send({ toStage: 'bao_gia', enteredAt: '2030-02-03T03:00:00.000Z', note: 'Khách chốt phương án' }).expect(201);
    expect(t1.body).toMatchObject({ fromStage: 'tu_van', toStage: 'bao_gia', source: 'manual', note: 'Khách chốt phương án', actor: { fullName: NAMES.MANAGER } });
    // a date earlier than the latest history entry is refused; a tie is allowed
    const early = await api().post(`/api/v1/sites/${siteId}/stage-transitions`).set(bearer(owner)).send({ toStage: 'lap_dat', enteredAt: '2030-02-02T03:00:00.000Z' }).expect(400);
    expect(early.body.message).toMatch(/sớm hơn/);
    await api().post(`/api/v1/sites/${siteId}/stage-transitions`).set(bearer(owner)).send({ toStage: 'lap_dat', enteredAt: '2030-02-03T03:00:00.000Z' }).expect(201);
    const h = (await api().get(`/api/v1/sites/${siteId}/stage-history`).set(bearer(viewer)).expect(200)).body as { toStage: string; fromStage: string | null }[];
    expect(h.map((x) => x.toStage)).toEqual(['tu_van', 'bao_gia', 'lap_dat']); // tie ordered by id
    expect(h[0].fromStage).toBeNull();
    const site = (await api().get(`/api/v1/sites/${siteId}`).set(bearer(viewer)).expect(200)).body;
    expect(site.lifecycleStage).toBe('lap_dat');
    expect(site.stageDates.bao_gia).toEqual({ enteredAt: '2030-02-03T03:00:00.000Z', estimated: false });
    expect(site.stageDates.khao_sat).toBeNull();
    expect(site.stageDates.van_hanh).toBeNull();
  });

  it('rolls back the stage change when the history write fails', async () => {
    const { StageHistoryService } = await import('../src/modules/sites/stage-history.service');
    const orig = StageHistoryService.prototype.record;
    const spy = jest.spyOn(StageHistoryService.prototype, 'record').mockImplementationOnce(async function (this: unknown, ...a: Parameters<typeof orig>) {
      await orig.apply(this as never, a); throw new Error('boom');
    });
    const before = (await api().get(`/api/v1/sites/${siteId}/stage-history`).set(bearer(owner))).body.length;
    await api().post(`/api/v1/sites/${siteId}/stage-transitions`).set(bearer(owner)).send({ toStage: 'van_hanh' }).expect(500);
    spy.mockRestore();
    expect((await api().get(`/api/v1/sites/${siteId}`).set(bearer(owner))).body.lifecycleStage).toBe('lap_dat');
    expect((await api().get(`/api/v1/sites/${siteId}/stage-history`).set(bearer(owner))).body).toHaveLength(before);
  });

  it('concurrent transitions keep a consistent from→to chain', async () => {
    const id = (await mkSite(owner, customerId, 'Race site', { lifecycleStage: 'tu_van' })).id;
    const res = await Promise.all(['khao_sat', 'bao_gia', 'lap_dat'].map((toStage) => api().post(`/api/v1/sites/${id}/stage-transitions`).set(bearer(owner)).send({ toStage })));
    expect(res.every((r) => r.status === 201)).toBe(true);
    const rows = (await ds.query('SELECT from_stage, to_stage FROM site_stage_history WHERE site_id = ? ORDER BY id', [id])) as { from_stage: string | null; to_stage: string }[];
    expect(rows).toHaveLength(4);
    for (let i = 1; i < rows.length; i++) expect(rows[i].from_stage).toBe(rows[i - 1].to_stage);
    const [s] = (await ds.query('SELECT lifecycle_stage FROM sites WHERE id = ?', [id])) as { lifecycle_stage: string }[];
    expect(s.lifecycle_stage).toBe(rows[3].to_stage);
  });

  it('PATCH changing lifecycleStage needs sites:stage_write; other PATCHes and same-stage PATCHes do not', async () => {
    const id = (await mkSite(owner, customerId, 'Patch perm', { lifecycleStage: 'tu_van' })).id;
    const writer = await custom(['sites:read', 'sites:write', 'customers:read']);
    await api().patch(`/api/v1/sites/${id}`).set(bearer(writer)).send({ lifecycleStage: 'khao_sat' }).expect(403);
    expect((await api().get(`/api/v1/sites/${id}`).set(bearer(owner))).body.lifecycleStage).toBe('tu_van');
    await api().patch(`/api/v1/sites/${id}`).set(bearer(writer)).send({ lifecycleStage: 'tu_van', notes: 'ok' }).expect(200);
    await api().patch(`/api/v1/sites/${id}`).set(bearer(writer)).send({ notes: 'ok2' }).expect(200);
    await api().patch(`/api/v1/sites/${id}`).set(bearer(manager)).send({ lifecycleStage: 'khao_sat' }).expect(200);
  });

  it('PATCH of lifecycleStage also lands in the history', async () => {
    const id = (await mkSite(owner, customerId, 'Patch site', { lifecycleStage: 'tu_van' })).id;
    await api().patch(`/api/v1/sites/${id}`).set(bearer(owner)).send({ lifecycleStage: 'khao_sat' }).expect(200);
    const h = (await api().get(`/api/v1/sites/${id}/stage-history`).set(bearer(owner))).body as { toStage: string }[];
    expect(h.map((x) => x.toStage)).toEqual(['tu_van', 'khao_sat']);
  });
});

describe('customer activities', () => {
  let cust: string, otherCust: string, site: string, otherOrgSite: string, otherOrgCust: string;
  beforeAll(async () => {
    cust = await mkCustomer(owner, 'Act KH'); otherCust = await mkCustomer(owner, 'Act KH2');
    site = (await mkSite(owner, cust, 'Act site')).id;
    otherOrgCust = await mkCustomer(other, 'Foreign KH'); otherOrgSite = (await mkSite(other, otherOrgCust, 'Foreign site')).id;
  });
  const base = () => `/api/v1/customers/${cust}/activities`;

  it('guards', async () => {
    await api().get(base()).expect(401);
    await api().post(base()).set(bearer(viewer)).send({ type: 'gap_mat' }).expect(403);
    await api().get(base()).set(bearer(viewer)).expect(200);
    await api().get(base()).set(bearer(other)).expect(404);
    await api().post(base()).set(bearer(other)).send({ type: 'gap_mat' }).expect(404);
    await api().post(base()).set(bearer(owner)).send({ type: 'xx' }).expect(400);
    await api().post(base()).set(bearer(owner)).send({ type: 'gap_mat', occurredAt: 'x' }).expect(400);
  });

  it('CRUD, ordering newest first, soft delete, actor from JWT', async () => {
    const a = (await api().post(base()).set(bearer(tech)).send({ type: 'goi_dien', occurredAt: '2025-01-01T01:00:00.000Z', note: 'a', siteId: site }).expect(201)).body;
    expect(a).toMatchObject({ customerId: cust, siteId: site, type: 'goi_dien', source: 'manual', actor: { fullName: NAMES.TECHNICIAN } });
    const b = (await api().post(base()).set(bearer(manager)).send({ type: 'gap_mat', occurredAt: '2025-01-02T01:00:00.000Z' }).expect(201)).body;
    const list = (await api().get(base()).set(bearer(viewer)).expect(200)).body;
    expect(list.items.map((x: { id: string }) => x.id)).toEqual([b.id, a.id]);
    expect(list.total).toBe(2);
    const up = (await api().patch(`${base()}/${a.id}`).set(bearer(manager)).send({ note: 'sửa', type: 'khao_sat' }).expect(200)).body;
    expect(up).toMatchObject({ note: 'sửa', type: 'khao_sat', siteId: site });
    await api().patch(`${base()}/${a.id}`).set(bearer(manager)).send({ type: null }).expect(400);
    await api().patch(`${base()}/${a.id}`).set(bearer(viewer)).send({ note: 'x' }).expect(403);
    await api().patch(`${base()}/${a.id}`).set(bearer(other)).send({ note: 'x' }).expect(404);
    await api().delete(`${base()}/${a.id}`).set(bearer(other)).expect(404);
    await api().delete(`${base()}/${a.id}`).set(bearer(viewer)).expect(403);
    await api().delete(`${base()}/${a.id}`).set(bearer(manager)).expect(204);
    await api().delete(`${base()}/${a.id}`).set(bearer(manager)).expect(404);
    expect((await api().get(base()).set(bearer(owner))).body.total).toBe(1);
    // activity of another customer is not reachable through this customer's path
    await api().patch(`/api/v1/customers/${otherCust}/activities/${b.id}`).set(bearer(owner)).send({ note: 'x' }).expect(404);
  });

  it('site must be in the same org (404) and the same customer (400)', async () => {
    const otherCustSite = (await mkSite(owner, otherCust, 'Other cust site')).id;
    await api().post(base()).set(bearer(owner)).send({ type: 'gap_mat', siteId: otherOrgSite }).expect(404);
    await api().post(base()).set(bearer(owner)).send({ type: 'gap_mat', siteId: otherCustSite }).expect(400);
    await api().post(base()).set(bearer(owner)).send({ type: 'gap_mat', siteId: '999999999' }).expect(404);
    await api().post(base()).set(bearer(owner)).send({ type: 'gap_mat', siteId: 'abc' }).expect(400);
    const b = (await api().post(base()).set(bearer(owner)).send({ type: 'gap_mat' }).expect(201)).body;
    await api().patch(`${base()}/${b.id}`).set(bearer(owner)).send({ siteId: otherCustSite }).expect(400);
    await api().patch(`${base()}/${b.id}`).set(bearer(owner)).send({ siteId: otherOrgSite }).expect(404);
  });
});

describe('activity attachments', () => {
  let cust: string, act: string, fileId: string;
  const upload = (token: string, entityId: string) =>
    api().post('/api/v1/files').set(bearer(token)).field('module', 'customers').field('entityType', 'customer_activity').field('entityId', entityId).attach('file', Buffer.from('hello'), 'bien-ban.txt');
  beforeAll(async () => {
    cust = await mkCustomer(owner, 'File KH');
    act = (await api().post(`/api/v1/customers/${cust}/activities`).set(bearer(owner)).send({ type: 'ghi_chu' }).expect(201)).body.id;
  });

  it('negative paths first: cross-tenant, unknown entity, no write permission', async () => {
    await upload(other, act).expect(404);
    await upload(owner, '999999999').expect(404);
    await upload(viewer, act).expect(403); // no files:write
    await api().get(`/api/v1/files?entityType=customer_activity&entityId=${act}`).set(bearer(other)).expect(404);
  });

  it('link, list, download, unlink for the right roles; foreign tenant gets 404 throughout', async () => {
    const up = await upload(tech, act).expect(201);
    fileId = up.body.id;
    expect(up.body).toMatchObject({ entityType: 'customer_activity', entityId: act });
    const list = await api().get(`/api/v1/files?entityType=customer_activity&entityId=${act}`).set(bearer(viewer)).expect(200);
    expect(list.body.items.map((f: { id: string }) => f.id)).toEqual([fileId]);
    const dl = await api().get(`/api/v1/files/${fileId}/download`).set(bearer(viewer)).expect(200);
    expect(dl.text ?? dl.body.toString()).toContain('hello');
    await api().get(`/api/v1/files/${fileId}/download`).set(bearer(other)).expect(404);
    await api().delete(`/api/v1/files/${fileId}`).set(bearer(other)).expect(404);
    await api().delete(`/api/v1/files/${fileId}`).set(bearer(viewer)).expect(403);
    await api().delete(`/api/v1/files/${fileId}`).set(bearer(manager)).expect(204);
    await api().get(`/api/v1/files/${fileId}/download`).set(bearer(owner)).expect(404);
  });

  it('a deleted activity cannot receive or list files', async () => {
    await api().delete(`/api/v1/customers/${cust}/activities/${act}`).set(bearer(owner)).expect(204);
    await upload(owner, act).expect(404);
    await api().get(`/api/v1/files?entityType=customer_activity&entityId=${act}`).set(bearer(owner)).expect(404);
  });
});

describe('journey', () => {
  it('guards and cross-tenant', async () => {
    await api().get('/api/v1/customers/1/journey').expect(401);
    const c = await mkCustomer(owner, 'Journey guard');
    await api().get(`/api/v1/customers/${c}/journey`).set(bearer(other)).expect(404);
    await api().get('/api/v1/customers/abc/journey').set(bearer(owner)).expect(404);
  });

  it('missing history: only the CURRENT stage gets an estimated date (site.createdAt)', async () => {
    const c = await mkCustomer(owner, 'Journey fallback');
    const s = await mkSite(owner, c, 'No history', { lifecycleStage: 'van_hanh' });
    await ds.query('DELETE FROM site_stage_history WHERE site_id = ?', [s.id]); // legacy site created before the history existed
    const j = (await api().get(`/api/v1/customers/${c}/journey`).set(bearer(viewer)).expect(200)).body;
    const [js] = j.sites;
    expect(js).toMatchObject({ id: s.id, lifecycleStage: 'van_hanh', projectPath: `/projects/${s.id}` });
    const [row] = (await ds.query('SELECT created_at FROM sites WHERE id = ?', [s.id])) as { created_at: Date }[];
    expect(js.stageDates.van_hanh).toEqual({ enteredAt: row.created_at.toISOString(), estimated: true });
    for (const st of SITE_LIFECYCLE_STAGES.filter((x) => x !== 'van_hanh')) expect(js.stageDates[st]).toBeNull();
    const site = (await api().get(`/api/v1/sites/${s.id}`).set(bearer(owner))).body;
    expect(site.stageDates.van_hanh.estimated).toBe(true);
    expect(site.stageDates.tu_van).toBeNull();
  });

  it('merges site, stage, activity events chronologically and deterministically', async () => {
    const c = await mkCustomer(owner, 'Journey order');
    const s = await mkSite(owner, c, 'Ordered', { lifecycleStage: 'tu_van', commissioningDate: '2025-02-01' });
    const T = (d: string) => `2030-01-${d}T03:00:00.000Z`;
    await api().post(`/api/v1/sites/${s.id}/stage-transitions`).set(bearer(owner)).send({ toStage: 'khao_sat', enteredAt: T('10') }).expect(201);
    await api().post(`/api/v1/customers/${c}/activities`).set(bearer(owner)).send({ type: 'gap_mat', occurredAt: T('10') }).expect(201); // same instant as the stage change
    await api().post(`/api/v1/customers/${c}/activities`).set(bearer(owner)).send({ type: 'goi_dien', occurredAt: T('05'), siteId: s.id }).expect(201);
    const a = (await api().get(`/api/v1/customers/${c}/journey`).set(bearer(viewer)).expect(200)).body;
    const b = (await api().get(`/api/v1/customers/${c}/journey`).set(bearer(viewer)).expect(200)).body;
    expect(a).toEqual(b);
    const times = a.events.map((e: { occurredAt: string }) => e.occurredAt);
    expect([...times].sort()).toEqual(times);
    const kinds = a.events.map((e: { kind: string }) => e.kind);
    expect(kinds).toContain('site_created'); expect(kinds).toContain('commissioned');
    const at10 = a.events.filter((e: { occurredAt: string }) => e.occurredAt === T('10')).map((e: { kind: string }) => e.kind);
    expect(at10).toEqual(['stage_changed', 'activity']); // kind rank tiebreak
    const act = a.events.find((e: { kind: string }) => e.kind === 'activity');
    expect(act).toMatchObject({ title: 'Gọi điện', source: 'manual', siteId: s.id, actor: { fullName: NAMES.OWNER }, meta: { activityType: 'goi_dien' } });
    expect(a.events.find((e: { kind: string }) => e.kind === 'commissioned').occurredAt).toBe('2025-02-01T00:00:00.000Z');
    expect(a.sites[0].stageDates.khao_sat).toEqual({ enteredAt: T('10'), estimated: false });
    expect(a.truncated).toBe(false);
  });

  it('includes alerts/tickets of the customer sites when the caller may read them', async () => {
    const [cu] = (await ds.query("SELECT c.id FROM customers c JOIN organizations o ON o.id = c.organization_id WHERE o.code = 'DTSOLAR' AND c.code = 'KH-0009'")) as { id: string }[];
    const j = (await api().get(`/api/v1/customers/${cu.id}/journey`).set(bearer(dt)).expect(200)).body;
    const kinds = new Set(j.events.map((e: { kind: string }) => e.kind));
    for (const k of ['site_created', 'stage_changed', 'commissioned', 'activity', 'alert', 'ticket']) expect(kinds).toContain(k);
    expect(j.events.filter((e: { kind: string }) => e.kind === 'alert').length).toBeLessThanOrEqual(20);
  });
  it('flags draft sites and marks events of simulator sites as simulated (vendor sites are not)', async () => {
    const [cu] = (await ds.query("SELECT c.id FROM customers c JOIN organizations o ON o.id = c.organization_id WHERE o.code = 'DTSOLAR' AND c.code = 'KH-0009'")) as { id: string }[];
    const j = (await api().get(`/api/v1/customers/${cu.id}/journey`).set(bearer(dt)).expect(200)).body;
    for (const s of j.sites) expect(s).toMatchObject({ isDraft: false, telemetrySource: 'simulated' });
    const derived = j.events.filter((e: { kind: string }) => ['alert', 'ticket', 'site_created', 'commissioned'].includes(e.kind));
    expect(derived.length).toBeGreaterThan(0);
    for (const e of derived) expect(e.simulated).toBe(true);
    for (const e of j.events.filter((x: { kind: string }) => x.kind === 'activity')) expect(e.simulated).toBeUndefined();

    const c = await mkCustomer(owner, 'Journey draft');
    const draft = (await api().post('/api/v1/sites').set(bearer(owner)).send({ customerId: c, name: `Draft ${uniq}`, status: 'ban_nhap' }).expect(201)).body as { id: string };
    const live = await mkSite(owner, c, 'Vendor');
    await ds.query("UPDATE sites SET telemetry_source = 'vendor' WHERE id = ?", [live.id]);
    const k = (await api().get(`/api/v1/customers/${c}/journey`).set(bearer(owner)).expect(200)).body;
    const byId = (id: string) => k.sites.find((x: { id: string }) => x.id === id);
    expect(byId(draft.id)).toMatchObject({ isDraft: true, telemetrySource: 'simulated' });
    expect(byId(live.id)).toMatchObject({ isDraft: false, telemetrySource: 'vendor' });
    const created = (id: string) => k.events.find((e: { key: string }) => e.key === `site_created:${id}`);
    expect(created(draft.id).simulated).toBe(true);
    expect(created(live.id).simulated).toBeUndefined();
  });
});

describe('journey permissions and bounds', () => {
  it('omits alerts/tickets without alerts:read/tickets:read and everything site-derived without sites:read', async () => {
    const c = await mkCustomer(owner, 'Journey perms');
    const site = await mkSite(owner, c, 'Perm site');
    await ds.query("INSERT INTO tickets (organization_id, code, site_id, title) SELECT organization_id, CONCAT('BT-T', id), id, 'T' FROM sites WHERE id = ?", [site.id]);
    await ds.query("INSERT INTO alerts (organization_id, site_id, type, severity, title, description, window_date, window_end, detected_at, last_detected_at, drop_pct, baseline_value, current_value, threshold_pct, expected_slots, current_slots, baseline_days, fixture_key) SELECT organization_id, id, 'output_drop', 'cao', 'A', 'd', '2030-01-01', NOW(3), NOW(3), NOW(3), 1, 1, 1, 1, 1, 1, 7, CONCAT('jy-', id) FROM sites WHERE id = ?", [site.id]);
    await api().post(`/api/v1/customers/${c}/activities`).set(bearer(owner)).send({ type: 'ghi_chu' }).expect(201);
    const kinds = async (perms: string[]) => {
      const j = (await api().get(`/api/v1/customers/${c}/journey`).set(bearer(await custom(perms))).expect(200)).body;
      return { sites: j.sites.length, kinds: new Set(j.events.map((e: { kind: string }) => e.kind)) };
    };
    const full = await kinds(['customers:read', 'sites:read', 'alerts:read', 'tickets:read']);
    expect(full.sites).toBe(1); expect(full.kinds).toContain('ticket'); expect(full.kinds).toContain('alert');
    const noAT = await kinds(['customers:read', 'sites:read']);
    expect(noAT.sites).toBe(1); expect(noAT.kinds).toContain('stage_changed');
    expect(noAT.kinds).not.toContain('ticket'); expect(noAT.kinds).not.toContain('alert');
    const noSites = await kinds(['customers:read', 'alerts:read', 'tickets:read']);
    expect(noSites.sites).toBe(0);
    expect([...noSites.kinds]).toEqual(['activity']);
  });

  it('sets truncated=true when a source exceeds its bound', async () => {
    const c = await mkCustomer(owner, 'Journey truncated');
    const [row] = (await ds.query('SELECT organization_id AS org FROM customers WHERE id = ?', [c])) as { org: string }[];
    const vals = Array.from({ length: 101 }, (_, i) => `(${row.org}, ${c}, 'ghi_chu', '2030-03-01 00:00:${String(i % 60).padStart(2, '0')}.${String(i).padStart(3, '0')}', 'manual')`).join(',');
    await ds.query(`INSERT INTO customer_activities (organization_id, customer_id, type, occurred_at, source) VALUES ${vals}`);
    const j = (await api().get(`/api/v1/customers/${c}/journey`).set(bearer(viewer)).expect(200)).body;
    expect(j.truncated).toBe(true);
    expect(j.events.filter((e: { kind: string }) => e.kind === 'activity')).toHaveLength(100);
  });
});

describe('KH-0009 demo history', () => {
  it('is present, marked demo, and re-seeding neither duplicates nor drops manual rows', async () => {
    const [cu] = (await ds.query("SELECT c.id, c.organization_id AS org FROM customers c JOIN organizations o ON o.id = c.organization_id WHERE o.code = 'DTSOLAR' AND c.code = 'KH-0009'")) as { id: string; org: string }[];
    const [site] = (await ds.query("SELECT id FROM sites WHERE organization_id = ? AND slug = 'long-an-1'", [cu.org])) as { id: string }[];
    const manual = (await api().post(`/api/v1/customers/${cu.id}/activities`).set(bearer(dt)).send({ type: 'ghi_chu', note: 'manual after seed' }).expect(201)).body.id;
    const count = async () => ({
      demoHist: Number(((await ds.query("SELECT COUNT(*) n FROM site_stage_history WHERE site_id = ? AND source = 'demo'", [site.id])) as { n: string }[])[0].n),
      demoAct: Number(((await ds.query("SELECT COUNT(*) n FROM customer_activities WHERE customer_id = ? AND source = 'demo'", [cu.id])) as { n: string }[])[0].n),
    });
    const before = await count();
    expect(before.demoHist).toBe(6);
    expect(before.demoAct).toBeGreaterThanOrEqual(5);
    expect(before.demoAct).toBeLessThanOrEqual(7);
    const stages = (await api().get(`/api/v1/sites/${site.id}/stage-history`).set(bearer(dt))).body as { toStage: string; source: string; enteredAt: string }[];
    expect(stages.filter((s) => s.source === 'demo').map((s) => s.toStage)).toEqual(['tu_van', 'khao_sat', 'bao_gia', 'lap_dat', 'van_hanh', 'bao_tri']);
    await runSeed(ds); await runSeed(ds);
    expect(await count()).toEqual(before);
    const list = (await api().get(`/api/v1/customers/${cu.id}/activities?pageSize=100`).set(bearer(dt))).body.items as { id: string; source: string }[];
    expect(list.find((a) => a.id === manual)?.source).toBe('manual');
    const [{ n }] = (await ds.query('SELECT COUNT(*) n FROM customer_activities WHERE customer_id = ? AND deleted_at IS NULL AND source = "manual" AND id = ?', [cu.id, manual])) as { n: string }[];
    expect(Number(n)).toBe(1);
  });

  it('a manual stage change survives a re-seed: site stage and history still agree', async () => {
    const [site] = (await ds.query("SELECT s.id, s.organization_id AS org FROM sites s JOIN organizations o ON o.id = s.organization_id WHERE o.code = 'DTSOLAR' AND s.slug = 'long-an-1'")) as { id: string; org: string }[];
    let manualId: string | undefined;
    try {
      const t = await api().post(`/api/v1/sites/${site.id}/stage-transitions`).set(bearer(dt)).send({ toStage: 'van_hanh', enteredAt: '2030-01-01T00:00:00.000Z', note: 'manual after seed' }).expect(201);
      manualId = t.body.id;
      await runSeed(ds); await runSeed(ds);
      const [cur] = (await ds.query('SELECT lifecycle_stage s FROM sites WHERE id = ?', [site.id])) as { s: string }[];
      expect(cur.s).toBe('van_hanh'); // step 30 must not revert it
      const hist = (await api().get(`/api/v1/sites/${site.id}/stage-history`).set(bearer(dt)).expect(200)).body as { id: string; toStage: string; source: string }[];
      expect(hist[hist.length - 1]).toMatchObject({ id: manualId, toStage: 'van_hanh', source: 'manual' });
      expect(hist.filter((h) => h.source === 'demo')).toHaveLength(6);
    } finally {
      if (manualId) await ds.query('DELETE FROM site_stage_history WHERE id = ?', [manualId]);
      await ds.query("UPDATE sites SET lifecycle_stage = 'bao_tri' WHERE id = ?", [site.id]);
    }
    await runSeed(ds); // back to the fixture: no non-demo history left, stage stays bao_tri
    const [back] = (await ds.query('SELECT lifecycle_stage s FROM sites WHERE id = ?', [site.id])) as { s: string }[];
    expect(back.s).toBe('bao_tri');
  });
});

describe('stage change with activity + bulk stage change (#271)', () => {
  let cust: string, s1: string, s2: string, s3: string, foreign: string;
  const T0 = '2027-03-01T08:00:00.000Z';
  const post = (url: string, token: string, body: object) => api().post(url).set(bearer(token)).send(body);
  const bulk = (token: string, body: object, c = cust) => post(`/api/v1/customers/${c}/stage-transitions`, token, body);
  const acts = async (siteId: string) => (await ds.query('SELECT type, note, occurred_at o, created_by cb, customer_id c FROM customer_activities WHERE site_id = ? AND deleted_at IS NULL', [siteId])) as { type: string; note: string | null; o: Date; cb: string; c: string }[];
  beforeAll(async () => {
    cust = await mkCustomer(owner, 'Bulk KH');
    [s1, s2, s3] = await Promise.all(['A', 'B', 'C'].map(async (n) => (await mkSite(owner, cust, `Bulk ${n}`, { lifecycleStage: 'tu_van' })).id));
    foreign = (await mkSite(other, await mkCustomer(other, 'Bulk foreign'), 'Bulk foreign site')).id;
  });

  it('single transition + activity: one call writes history and activity with the same occurredAt, note falls back to the transition note', async () => {
    const r = await post(`/api/v1/sites/${s1}/stage-transitions`, owner, { toStage: 'khao_sat', enteredAt: T0, note: 'Đã khảo sát', activity: { type: 'khao_sat' } }).expect(201);
    expect(r.body).toMatchObject({ siteId: s1, fromStage: 'tu_van', toStage: 'khao_sat', source: 'manual' });
    const a = await acts(s1);
    expect(a).toHaveLength(1);
    expect(a[0]).toMatchObject({ type: 'khao_sat', note: 'Đã khảo sát', c: cust });
    expect(new Date(a[0].o).toISOString()).toBe(T0);
    const r2 = await post(`/api/v1/sites/${s1}/stage-transitions`, manager, { toStage: 'bao_gia', enteredAt: T0, activity: { type: 'gui_bao_gia', note: 'Gửi bản 1' } }).expect(201);
    expect(r2.body.actor.fullName).toBe(NAMES.MANAGER);
    expect((await acts(s1)).map((x) => x.note).sort()).toEqual(['Gửi bản 1', 'Đã khảo sát']);
    await post(`/api/v1/sites/${s1}/stage-transitions`, owner, { toStage: 'bao_gia', activity: { type: 'khao_sat' } }).expect(409); // same stage: nothing written
    expect(await acts(s1)).toHaveLength(2);
  });

  it('without activity the response and behaviour are unchanged; bad activity type → 400', async () => {
    const r = await post(`/api/v1/sites/${s3}/stage-transitions`, owner, { toStage: 'khao_sat' }).expect(201);
    expect(Object.keys(r.body).sort()).toEqual(['actor', 'createdAt', 'enteredAt', 'fromStage', 'id', 'note', 'siteId', 'source', 'toStage']);
    expect(await acts(s3)).toHaveLength(0);
    await post(`/api/v1/sites/${s3}/stage-transitions`, owner, { toStage: 'bao_gia', activity: { type: 'nope' } }).expect(400);
  });

  it('activity without customers:activity_write → 403 (no stage change), same body without activity is fine', async () => {
    const onlyStage = await custom(['sites:stage_write', 'sites:read']);
    await post(`/api/v1/sites/${s2}/stage-transitions`, onlyStage, { toStage: 'khao_sat', activity: { type: 'khao_sat' } }).expect(403);
    const [row] = (await ds.query('SELECT lifecycle_stage s FROM sites WHERE id = ?', [s2])) as { s: string }[];
    expect(row.s).toBe('tu_van');
    await bulk(onlyStage, { siteIds: [s2], toStage: 'khao_sat', logActivity: { type: 'khao_sat' } }).expect(403);
    await post(`/api/v1/sites/${s2}/stage-transitions`, onlyStage, { toStage: 'khao_sat' }).expect(201);
  });

  it('bulk happy path: several sites, one activity each, ids as decimal strings, MANAGER allowed, TECHNICIAN 403', async () => {
    await mkSite(owner, cust, 'Bulk D', { lifecycleStage: 'tu_van' }).then(async (d) => {
      const r = await bulk(manager, { siteIds: [d.id, s2], toStage: 'lap_dat', enteredAt: T0, note: 'Ký xong', logActivity: { type: 'ky_hop_dong' } }).expect(201);
      expect(r.body).toHaveLength(2);
      expect(r.body.map((h: { siteId: string }) => h.siteId).sort()).toEqual([d.id, s2].sort());
      for (const h of r.body) { expect(typeof h.id).toBe('string'); expect(h).toMatchObject({ toStage: 'lap_dat', source: 'manual', note: 'Ký xong' }); }
      for (const id of [d.id, s2]) {
        const a = await acts(id);
        expect(a).toHaveLength(1);
        expect(a[0]).toMatchObject({ type: 'ky_hop_dong', note: 'Ký xong' });
        expect(new Date(a[0].o).toISOString()).toBe(T0);
      }
    });
    await bulk(tech, { siteIds: [s3], toStage: 'lap_dat' }).expect(403);
    await bulk(owner, { siteIds: [s3], toStage: 'lap_dat' }).expect(201);
  });

  it('bulk 409: same stage or older enteredAt rejects the whole batch and lists the offending siteIds; nothing is written', async () => {
    const f1 = (await mkSite(owner, cust, 'Bulk F1', { lifecycleStage: 'tu_van' })).id;
    const f2 = (await mkSite(owner, cust, 'Bulk F2', { lifecycleStage: 'khao_sat' })).id;
    const f3 = (await mkSite(owner, cust, 'Bulk F3', { lifecycleStage: 'tu_van' })).id;
    await post(`/api/v1/sites/${f3}/stage-transitions`, owner, { toStage: 'bao_gia', enteredAt: '2027-06-01T00:00:00.000Z' }).expect(201);
    const r = await bulk(owner, { siteIds: [f1, f2, f3], toStage: 'khao_sat', enteredAt: '2027-05-01T00:00:00.000Z', logActivity: { type: 'khao_sat' } }).expect(409);
    expect(r.body.statusCode).toBe(409);
    expect((r.body.details as string[]).map((d) => d.split(':')[0]).sort()).toEqual([f2, f3].sort());
    for (const [id, st] of [[f1, 'tu_van'], [f2, 'khao_sat'], [f3, 'bao_gia']]) {
      const [row] = (await ds.query('SELECT lifecycle_stage s FROM sites WHERE id = ?', [id])) as { s: string }[];
      expect(row.s).toBe(st);
      expect(await acts(id)).toHaveLength(0);
    }
  });

  it('bulk guards: cross-tenant / foreign-customer / unknown ids → 404, drafts 400, siteIds 1..50 unique, bad body 400, 401', async () => {
    await bulk(owner, { siteIds: [s1, foreign], toStage: 'lap_dat' }).expect(404);
    await bulk(other, { siteIds: [s1], toStage: 'lap_dat' }).expect(404);
    await bulk(owner, { siteIds: [s1], toStage: 'lap_dat' }, '999999999').expect(404);
    const otherCust = await mkCustomer(owner, 'Bulk other KH');
    await bulk(owner, { siteIds: [s1], toStage: 'lap_dat' }, otherCust).expect(404); // site of another customer
    const draft = (await api().post('/api/v1/sites').set(bearer(owner)).send({ customerId: cust, name: `Bulk draft ${uniq}`, status: 'ban_nhap' }).expect(201)).body as { id: string };
    await bulk(owner, { siteIds: [draft.id], toStage: 'lap_dat' }).expect(400);
    await bulk(owner, { siteIds: [], toStage: 'lap_dat' }).expect(400);
    await bulk(owner, { siteIds: Array.from({ length: 51 }, (_, i) => String(i + 1)), toStage: 'lap_dat' }).expect(400);
    await bulk(owner, { siteIds: [s1, s1], toStage: 'lap_dat' }).expect(400);
    await bulk(owner, { siteIds: ['abc'], toStage: 'lap_dat' }).expect(400);
    await bulk(owner, { siteIds: [s1], toStage: 'nope' }).expect(400);
    await api().post(`/api/v1/customers/${cust}/stage-transitions`).send({ siteIds: [s1], toStage: 'lap_dat' }).expect(401);
    const [row] = (await ds.query('SELECT lifecycle_stage s FROM sites WHERE id = ?', [s1])) as { s: string }[];
    expect(row.s).toBe('bao_gia');
  });
});
