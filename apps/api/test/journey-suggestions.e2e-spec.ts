import 'reflect-metadata';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { ROLE_PERMISSIONS, RoleCode, type JourneySuggestionDto } from '@dt/shared';
import { Organization } from '../src/database/entities/organization.entity';
import { Role } from '../src/database/entities/role.entity';
import { User } from '../src/database/entities/user.entity';
import { loadEnv } from '../src/config/env';
import { runSeed } from '../src/database/seeds/seed';
import { bearer, loginToken } from './helpers';

loadEnv();
process.env.STORAGE_ROOT = mkdtempSync(join(tmpdir(), 'dt-suggest-test-'));

let app: INestApplication;
let ds: DataSource;
let owner: string, viewer: string, other: string, dt: string;
let ownerUser: { id: string; org: string };
const orgIds: string[] = [];
const api = () => request(app.getHttpServer());
const uniq = Math.random().toString(36).slice(2, 7);
/** Org A's frozen business clock (like a demo org); the real date is far later. */
const FROZEN = new Date('2025-01-20T03:00:00.000Z');
const ago = (days: number): Date => new Date(FROZEN.getTime() - days * 86_400_000);
let jwt: JwtService;
let orgA: string;

const mkCustomer = async (name: string) => (await api().post('/api/v1/customers').set(bearer(owner)).send({ name: `${name} ${uniq}` }).expect(201)).body.id as string;
/** Creates a site, then replaces its history with ONE row: `stage` entered `days` before the frozen clock. */
const mkSite = async (customerId: string, name: string, stage: string, days: number | null, extra: object = {}): Promise<string> => {
  const id = (await api().post('/api/v1/sites').set(bearer(owner)).send({ customerId, name: `${name} ${uniq}`, capacityKwp: 100, lifecycleStage: stage, ...extra }).expect(201)).body.id as string;
  await ds.query('DELETE FROM site_stage_history WHERE site_id = $1', [id]);
  if (days !== null) await ds.query('INSERT INTO site_stage_history (organization_id, site_id, to_stage, entered_at, source, created_at, updated_at) VALUES ($1, $2, $3, $4, \'manual\', NOW(), NOW())', [orgA, id, stage, ago(days)]);
  return id;
};
const activity = (customerId: string, type: string, days: number, siteId?: string) =>
  api().post(`/api/v1/customers/${customerId}/activities`).set(bearer(owner)).send({ type, occurredAt: ago(days).toISOString(), ...(siteId ? { siteId } : {}) }).expect(201);
const suggest = async (qs: string, token = owner) => (await api().get(`/api/v1/journey/suggestions${qs}`).set(bearer(token)).expect(200)).body as { items: JourneySuggestionDto[]; total: number };
const ids = (r: { items: JourneySuggestionDto[] }) => r.items.map((i) => i.id);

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
  jwt = app.get(JwtService);
  const mkOrg = async (tag: string) => {
    const code = `JS${tag}${Date.now().toString(36)}`.toUpperCase();
    const org = await ds.getRepository(Organization).save({ code, name: code });
    orgIds.push(org.id);
    const out = {} as Record<RoleCode, string>;
    for (const role of Object.values(RoleCode)) {
      const r = await ds.getRepository(Role).save(ds.getRepository(Role).create({ organizationId: org.id, code: role, name: role, permissions: [...ROLE_PERMISSIONS[role]] } as never)) as unknown as Role;
      const u = await ds.getRepository(User).save(ds.getRepository(User).create({ organizationId: org.id, roleId: r.id, email: `${role.toLowerCase()}@${code.toLowerCase()}.test`, fullName: role, passwordHash: 'x', isActive: true } as never)) as unknown as User;
      out[role] = await jwt.signAsync({ sub: u.id, org: org.id, orgCode: code, role, perms: ROLE_PERMISSIONS[role] });
    }
    return out;
  };
  const a = await mkOrg('A');
  orgA = orgIds[0];
  await ds.query('UPDATE organizations SET demo_now = $1 WHERE id = $2', [FROZEN, orgA]);
  ownerUser = ((await ds.query('SELECT id, organization_id AS org FROM users WHERE organization_id = $1 AND email COLLATE "C" LIKE $2', [orgA, 'owner@%'])) as { id: string; org: string }[])[0];
  owner = a.OWNER; viewer = a.VIEWER;
  other = (await mkOrg('B')).OWNER;
  dt = await loginToken(app, 'DTSOLAR', 'admin@dtsolar.vn');
});
afterAll(async () => {
  const tables = ((await ds.query("SELECT DISTINCT table_name AS t FROM information_schema.columns WHERE table_schema = current_schema() AND column_name = 'organization_id'")) as { t: string }[]).map((r) => r.t);
  for (const id of orgIds) {
    for (let pass = 0; pass < 6; pass++) {
      for (const t of tables) await ds.query(`DELETE FROM "${t}" WHERE organization_id = $1`, [id]).catch(() => null);
      await ds.query('DELETE FROM organizations WHERE id = $1', [id]).catch(() => null);
    }
  }
  await app?.close();
});

describe('stage suggestions', () => {
  it('lap_dat + recent simulated telemetry → van_hanh (mô phỏng); stale telemetry and no telemetry → none', async () => {
    const c = await mkCustomer('Live KH');
    const live = await mkSite(c, 'Live', 'lap_dat', 3);
    const stale = await mkSite(c, 'Stale', 'lap_dat', 3);
    await activity(c, 'ghi_chu', 1);
    await ds.query('INSERT INTO telemetry_samples (organization_id, site_id, device_id, recorded_at, power_kw, energy_interval_kwh, energy_total_kwh) VALUES ($1, $2, 900001, $3, 10, 2.5, 100), ($4, $5, 900002, $6, 10, 2.5, 100)', [orgA, live, ago(1), orgA, stale, ago(8)]);
    const r = await suggest(`?customerId=${c}`);
    expect(ids(r)).toEqual([`stage:${live}:van_hanh`]);
    expect(r.items[0]).toMatchObject({ kind: 'stage', currentStage: 'lap_dat', suggestedStage: 'van_hanh', customerId: c, siteId: live, simulated: true });
    expect(r.items[0].reason).toContain('mô phỏng');
    expect(r.items[0].evidence.some((e) => /\d{2}\/\d{2}\/\d{4}/.test(e.value))).toBe(true);
    expect(r.items[0].evidence.some((e) => e.label.includes('mô phỏng'))).toBe(true);
  });

  it('vendor site: connected + wall-clock-recent lastSampleAt → van_hanh; frozen-clock-recent but wall-clock-old → none', async () => {
    const c = await mkCustomer('Vendor KH');
    await activity(c, 'ghi_chu', 1);
    const fresh = await mkSite(c, 'VFresh', 'lap_dat', 3, { telemetrySource: 'vendor' });
    const old = await mkSite(c, 'VOld', 'lap_dat', 3, { telemetrySource: 'vendor' });
    await ds.query('UPDATE sites SET telemetry_source = \'vendor\' WHERE id IN ($1, $2)', [fresh, old]);
    const ins = (site: string, at: Date) => ds.query('INSERT INTO vendor_connections (organization_id, site_id, vendor, mode, external_plant_id, config, enabled, status, last_sample_at) VALUES ($1, $2, \'deye\', \'native\', $3, \'{}\', true, \'connected\', $4)', [orgA, site, `P${site}`, at]);
    await ins(fresh, new Date(Date.now() - 3_600_000));
    await ins(old, ago(1)); // recent next to the frozen demo clock, a year old on the wall clock
    const r = await suggest(`?customerId=${c}`);
    expect(ids(r)).toEqual([`stage:${fresh}:van_hanh`]);
    expect(r.items[0].simulated).toBe(false);
  });

  it('van_hanh + open ticket → bao_tri with ticket evidence; a finished ticket → none', async () => {
    const c = await mkCustomer('Ticket KH');
    const open = await mkSite(c, 'Open', 'van_hanh', 100);
    const done = await mkSite(c, 'Done', 'van_hanh', 100);
    const ins = (site: string, code: string, status: string) => ds.query('INSERT INTO tickets (organization_id, code, site_id, title, priority, status, created_at, updated_at) VALUES ($1, $2, $3, $4, \'cao\', $5, $6, $7)', [orgA, code, site, `Inverter lỗi ${code}`, status, ago(2), ago(2)]);
    await ins(open, `JS-${uniq}-1`, 'dang_xu_ly'); await ins(done, `JS-${uniq}-2`, 'hoan_thanh');
    const r = await suggest(`?customerId=${c}`);
    expect(ids(r)).toEqual([`stage:${open}:bao_tri`]);
    expect(r.items[0].evidence.map((e) => e.value).join('|')).toContain(`JS-${uniq}-1`);
    expect(r.items[0].evidence.map((e) => e.value)).toContain('18/01/2025');
  });

  it('activity-driven: gui_bao_gia after the stage entry → bao_gia; before the entry or a note → none', async () => {
    const c1 = await mkCustomer('Act KH');
    const s1 = await mkSite(c1, 'Act', 'khao_sat', 20);
    await activity(c1, 'gui_bao_gia', 2, s1);
    expect(ids(await suggest(`?siteId=${s1}`))).toEqual([`stage:${s1}:bao_gia`]);
    const c2 = await mkCustomer('Old act KH');
    const s2 = await mkSite(c2, 'OldAct', 'khao_sat', 20);
    await activity(c2, 'gui_bao_gia', 25, s2);
    expect(ids(await suggest(`?siteId=${s2}`)).filter((i) => i.startsWith('stage:'))).toEqual([]);
    const c3 = await mkCustomer('Note KH');
    const s3 = await mkSite(c3, 'Note', 'khao_sat', 20);
    await activity(c3, 'ghi_chu', 2, s3);
    expect(ids(await suggest(`?siteId=${s3}`)).filter((i) => i.startsWith('stage:'))).toEqual([]);
  });
});

describe('connection status is not live data', () => {
  it('lap_dat + da_ket_noi without fresh data (stale vendor sample, simulated without telemetry) → no stage suggestion', async () => {
    const c = await mkCustomer('Conn KH');
    await activity(c, 'ghi_chu', 1);
    const vend = await mkSite(c, 'ConnV', 'lap_dat', 3, { telemetrySource: 'vendor' });
    const sim = await mkSite(c, 'ConnS', 'lap_dat', 3);
    await ds.query("UPDATE sites SET telemetry_source = 'vendor', connection_status = 'da_ket_noi' WHERE id = $1", [vend]);
    await ds.query("UPDATE sites SET connection_status = 'da_ket_noi' WHERE id = $1", [sim]);
    await ds.query("INSERT INTO vendor_connections (organization_id, site_id, vendor, mode, external_plant_id, config, enabled, status, last_sample_at) VALUES ($1, $2, 'deye', 'native', $3, '{}', true, 'connected', $4)", [orgA, vend, `P${vend}`, new Date(Date.now() - 30 * 86_400_000)]);
    expect((await suggest(`?customerId=${c}`)).items.filter((i) => i.kind === 'stage')).toEqual([]);
  });
});

describe('reminders', () => {
  it('stuck_stage: > 30 days in a pre-operation stage (Clock-based), not at 30', async () => {
    const c = await mkCustomer('Stuck KH');
    await activity(c, 'goi_dien', 1);
    const stuck = await mkSite(c, 'Stuck', 'bao_gia', 45);
    await mkSite(c, 'Edge', 'khao_sat', 30);
    const r = await suggest(`?customerId=${c}`);
    expect(ids(r)).toEqual([`stuck:${stuck}`]);
    expect(r.items[0]).toMatchObject({ kind: 'stuck_stage', days: 45, suggestedActivityType: 'goi_dien', currentStage: 'bao_gia', simulated: false });
    expect(r.items[0].evidence.map((e) => e.value)).toContain('06/12/2024');
  });

  it('no_activity: customer with a pre-operation site idle > 14 days; fresh and future-dated activity are not stale', async () => {
    const stale = await mkCustomer('Idle KH');
    await mkSite(stale, 'Idle', 'tu_van', 5);
    await activity(stale, 'goi_dien', 20);
    const r = await suggest(`?customerId=${stale}`);
    expect(ids(r)).toEqual([`inactive:${stale}`]);
    expect(r.items[0]).toMatchObject({ kind: 'no_activity', days: 20, customerId: stale });
    expect(r.items[0].siteId).toBeUndefined();

    const fresh = await mkCustomer('Fresh KH');
    await mkSite(fresh, 'Fresh', 'tu_van', 5);
    await activity(fresh, 'goi_dien', 14);
    expect(ids(await suggest(`?customerId=${fresh}`))).toEqual([]);

    const future = await mkCustomer('Future KH');
    await mkSite(future, 'Future', 'tu_van', 5);
    await activity(future, 'goi_dien', -400);
    expect(ids(await suggest(`?customerId=${future}`))).toEqual([]);

    const operating = await mkCustomer('Operating KH');
    await mkSite(operating, 'Operating', 'van_hanh', 400);
    expect(ids(await suggest(`?customerId=${operating}`))).toEqual([]);
  });

  it('a site that already has a stage suggestion does not also get stuck_stage', async () => {
    const c = await mkCustomer('Both KH');
    await activity(c, 'goi_dien', 1);
    const s = await mkSite(c, 'Both', 'khao_sat', 60);
    await activity(c, 'gui_bao_gia', 2, s);
    expect(ids(await suggest(`?customerId=${c}`))).toEqual([`stage:${s}:bao_gia`]);
  });
});

describe('scope, drafts and read-only', () => {
  it('draft sites never produce suggestions or reminders', async () => {
    const c = await mkCustomer('Draft KH');
    const d = (await api().post('/api/v1/sites').set(bearer(owner)).send({ customerId: c, name: `Draft ${uniq}`, status: 'ban_nhap' }).expect(201)).body.id as string;
    await ds.query('UPDATE sites SET lifecycle_stage = \'lap_dat\', connection_status = \'da_ket_noi\' WHERE id = $1', [d]);
    await ds.query('DELETE FROM site_stage_history WHERE site_id = $1', [d]);
    expect(await suggest(`?customerId=${c}`)).toEqual({ items: [], total: 0 });
    expect(await suggest(`?siteId=${d}`)).toEqual({ items: [], total: 0 });
  });

  it('cross-tenant and malformed ids → 404; org comes from the JWT only', async () => {
    const c = await mkCustomer('Own KH');
    const s = await mkSite(c, 'Own', 'tu_van', 1);
    for (const qs of [`?customerId=${c}`, `?siteId=${s}`]) await api().get(`/api/v1/journey/suggestions${qs}`).set(bearer(other)).expect(404);
    for (const qs of ['?customerId=abc', '?siteId=abc', '?customerId=999999999999', '?siteId=999999999999', `?customerId=${c}&siteId=${(await mkSite(await mkCustomer('Else'), 'Else', 'tu_van', 1))}`]) await api().get(`/api/v1/journey/suggestions${qs}`).set(bearer(owner)).expect(404);
    // another org's data is never listed org-wide
    const otherList = await suggest('', other);
    expect(otherList.items.some((i) => i.customerId === c)).toBe(false);
  });

  it('limit: default, cap 100, invalid → 400; total is the full count', async () => {
    const c = await mkCustomer('Limit KH');
    await activity(c, 'goi_dien', 1);
    for (let i = 0; i < 3; i++) await mkSite(c, `Lim${i}`, 'bao_gia', 40 + i);
    const full = await suggest(`?customerId=${c}`);
    expect(full.total).toBe(3);
    const one = await suggest(`?customerId=${c}&limit=1`);
    expect(one.items).toHaveLength(1);
    expect(one.total).toBe(3);
    expect(one.items[0].days).toBe(42); // days desc
    expect((await suggest('?limit=100000')).items.length).toBeLessThanOrEqual(100);
    await api().get('/api/v1/journey/suggestions?siteId=1&siteId=2').set(bearer(owner)).expect(400);
    for (const bad of ['0', '-1', 'abc', '1.5']) await api().get(`/api/v1/journey/suggestions?limit=${bad}`).set(bearer(owner)).expect(400);
  });

  it('never writes: row counts are unchanged by calls', async () => {
    const count = async () => (await ds.query('SELECT (SELECT COUNT(*) FROM site_stage_history WHERE organization_id = $1) a, (SELECT COUNT(*) FROM customer_activities WHERE organization_id = $2) b, (SELECT COUNT(*) FROM sites WHERE organization_id = $3 AND updated_at > $4) c', [orgA, orgA, orgA, new Date(Date.now() - 1000)]))[0];
    const before = await count();
    await suggest(''); await suggest('?limit=5');
    expect(await count()).toEqual(before);
  });
});

describe('permissions', () => {
  it('401 without a token; VIEWER (customers:read + sites:read) may read; missing either permission → 403', async () => {
    await api().get('/api/v1/journey/suggestions').expect(401);
    await api().get('/api/v1/journey/suggestions').set(bearer(viewer)).expect(200);
    const tokenWith = (perms: string[]) => jwt.signAsync({ sub: ownerUser.id, org: ownerUser.org, orgCode: 'JSA', role: 'VIEWER', perms });
    await api().get('/api/v1/journey/suggestions').set(bearer(await tokenWith(['customers:read']))).expect(403);
    await api().get('/api/v1/journey/suggestions').set(bearer(await tokenWith(['sites:read']))).expect(403);
    await api().get('/api/v1/journey/suggestions').set(bearer(await tokenWith(['customers:read', 'sites:read']))).expect(200);
  });
});

describe('seeded DTSOLAR demo org', () => {
  it('shows stage suggestions (open tickets → bao_tri, kcn-da-nang → van_hanh) and a reminder, without touching the demo-flow site', async () => {
    const r = await suggest('?limit=100', dt);
    expect(r.total).toBeGreaterThanOrEqual(2);
    const stage = r.items.filter((i) => i.kind === 'stage');
    expect(stage.some((i) => i.suggestedStage === 'bao_tri')).toBe(true);
    const tn = stage.find((i) => i.siteName?.includes('KCN Đà Nẵng'));
    expect(tn).toMatchObject({ currentStage: 'lap_dat', suggestedStage: 'van_hanh', simulated: true });
    expect(r.items.some((i) => i.kind === 'no_activity' && i.customerCode === 'KH-0008')).toBe(true);
    // Long An 1 (alert-la1-output-drop) is already bao_tri: never a suggestion
    expect(r.items.some((i) => i.siteName?.includes('Long An 1'))).toBe(false);
    expect(stage.every((i) => i.evidence.length > 0 && typeof i.since === 'string')).toBe(true);
    const sorted = [...r.items].sort((a, b) => ['stage', 'stuck_stage', 'no_activity'].indexOf(a.kind) - ['stage', 'stuck_stage', 'no_activity'].indexOf(b.kind));
    expect(r.items.map((i) => i.kind)).toEqual(sorted.map((i) => i.kind));
  });
});
