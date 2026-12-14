import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import * as bcrypt from 'bcryptjs';
import { io, type Socket } from 'socket.io-client';
import request from 'supertest';
import { DataSource } from 'typeorm';
import {
  ROLE_PERMISSIONS, RoleCode, TICKET_STATUSES,
  type AlertAnalysisDto, type AlertDto, type CreateTechnicianResponse, type DetectResult, type TicketDetailDto, type TicketDto, type TicketStatus,
} from '@dt/shared';
import { AppModule } from '../src/app.module';
import { setupApp } from '../src/app.setup';
import { loadEnv } from '../src/config/env';
import { TechniciansPermissions1796812621954 } from '../src/database/migrations/1796812621954-TechniciansPermissions';
import { runSeed } from '../src/database/seeds/seed';
import { AlertDetectionService } from '../src/modules/alerts/alert-detection.service';
import { Clock } from '../src/core/clock';
import { generateSite } from '../src/modules/telemetry/telemetry.generator';
import { bearer } from './helpers';

loadEnv();
let app: INestApplication;
let url: string;
let http: ReturnType<typeof request>;
let ds: DataSource;
const created: string[] = [];
const sockets: Socket[] = [];
const uniq = () => `TK${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`.toUpperCase();
const serial = () => `SN-${Math.random().toString(36).slice(2, 10)}`.toUpperCase();
/** Monday 2026-06-15 16:00 local (09:00Z). Business time is fixed; nothing depends on the wall clock. */
const MONDAY = new Date('2026-06-15T09:00:00Z');
let NOW = MONDAY;

interface Tenant { token: string; org: string; code: string; customer: string; site: { id: string; devices: { id: string }[] } }
const login = async (org: string, email: string, password = 'demo123') =>
  (await http.post('/api/v1/auth/login').send({ organizationCode: org, email, password }).expect(200)).body.accessToken as string;

async function signup(): Promise<Tenant> {
  const code = uniq(); created.push(code);
  const res = await http.post('/api/v1/auth/signup').send({ organizationName: 'Công ty phiếu', organizationCode: code, fullName: 'Chủ', email: 'o@pb.vn', password: 'matkhau123' }).expect(201);
  const token = res.body.accessToken as string;
  const org = String((await ds.query('SELECT id FROM organizations WHERE code = ?', [code]))[0].id);
  const customer = (await http.post('/api/v1/customers').set(bearer(token)).send({ name: 'KH phiếu', contactName: 'Anh Ba', phone: '0901234567' }).expect(201)).body.id as string;
  return { token, org, code, customer, site: await mkSite({ token, org, customer }) };
}
async function mkSite(t: { token: string; org: string; customer: string }) {
  const res = await http.post('/api/v1/sites').set(bearer(t.token)).send({
    customerId: t.customer, name: `Site ${uniq()}`, capacityKwp: 300, connectorVendor: 'growatt', simulationProfile: 'output_drop',
    devices: Array.from({ length: 3 }, () => ({ type: 'inverter', vendor: 'growatt', serial: serial(), ratedKw: 100 })),
  }).expect(201);
  const site = res.body as { id: string; devices: { id: string }[] };
  await generateSite(ds, t.org, site.id, { now: MONDAY });
  return site;
}
/** Detects the site's alert and stores one analysis. */
async function alertOf(t: Tenant, siteId = t.site.id): Promise<{ alert: AlertDto; analysis: AlertAnalysisDto }> {
  const r = (await http.post(`/api/v1/sites/${siteId}/detect`).set(bearer(t.token)).expect(200)).body as DetectResult;
  const alert = r.created[0] ?? (await http.get(`/api/v1/alerts?siteId=${siteId}`).set(bearer(t.token)).expect(200)).body.items[0];
  const analysis = (await http.post(`/api/v1/alerts/${alert.id}/analysis`).set(bearer(t.token)).expect(200)).body as AlertAnalysisDto;
  return { alert, analysis };
}
/** A user of an arbitrary role inside a throwaway org (password demo123). */
async function mkUser(t: Tenant, role: RoleCode, opts: { active?: boolean } = {}): Promise<{ id: string; token: string; email: string }> {
  const email = `${role.toLowerCase()}-${Math.random().toString(36).slice(2, 8)}@pb.vn`;
  const [r] = await ds.query('SELECT id FROM roles WHERE organization_id = ? AND code = ?', [t.org, role]);
  const hash = await bcrypt.hash('demo123', 4);
  const ins = await ds.query('INSERT INTO users (organization_id, email, password_hash, full_name, role_id, is_active) VALUES (?, ?, ?, ?, ?, ?)', [t.org, email, hash, `${role} ${email}`, r.id, opts.active === false ? 0 : 1]);
  return { id: String(ins.insertId), token: await login(t.code, email), email };
}
const mkTech = async (t: Tenant, fullName = 'Kỹ thuật viên A') => {
  const res = await http.post('/api/v1/technicians').set(bearer(t.token)).send({ fullName, email: `kt-${Math.random().toString(36).slice(2, 8)}@pb.vn` }).expect(201);
  return res.body as CreateTechnicianResponse;
};
const post = (t: string, path: string, body: object = {}) => http.post(`/api/v1${path}`).set(bearer(t)).send(body);
const mkTicket = async (t: Tenant, body: object = {}): Promise<TicketDto> =>
  (await post(t.token, '/tickets', { siteId: t.site.id, title: 'Kiểm tra inverter', ...body }).expect(201)).body;
const setStatus = (id: string, status: TicketStatus) => ds.query('UPDATE tickets SET status = ? WHERE id = ?', [status, id]);
const detail = async (t: string, id: string) => (await http.get(`/api/v1/tickets/${id}`).set(bearer(t)).expect(200)).body as TicketDetailDto;
const count = async (sql: string, args: unknown[]) => Number((await ds.query(`SELECT COUNT(*) n FROM ${sql}`, args))[0].n);

let A: Tenant;
let B: Tenant;
let alertA: AlertDto;
let analysisA: AlertAnalysisDto;
let techA: CreateTechnicianResponse;
let viewerA: { id: string; token: string; email: string };
let managerA: { id: string; token: string; email: string };
let techLoginA: string;

beforeAll(async () => {
  process.env.AUTH_THROTTLE_LIMIT = '1000';
  const mod = await Test.createTestingModule({ imports: [AppModule] }).overrideProvider(Clock).useValue({ now: () => NOW, snapshotNow: async () => NOW, demoNow: async () => null }).compile();
  app = mod.createNestApplication();
  setupApp(app);
  await app.listen(0, '127.0.0.1');
  url = (await app.getUrl()).replace('[::1]', '127.0.0.1');
  ds = app.get(DataSource);
  app.get(AlertDetectionService).cooldownMs = 0;
  await runSeed(ds);
  http = request(app.getHttpServer());
  A = await signup();
  B = await signup();
  ({ alert: alertA, analysis: analysisA } = await alertOf(A));
  techA = await mkTech(A);
  techLoginA = await login(A.code, techA.technician.email, techA.temporaryPassword);
  viewerA = await mkUser(A, RoleCode.VIEWER);
  managerA = await mkUser(A, RoleCode.MANAGER);
}, 180000);

afterAll(async () => {
  sockets.forEach((s) => s.close());
  for (const code of created) {
    const org = '(SELECT id FROM organizations WHERE code = ?)';
    for (const t of ['ticket_events', 'tickets', 'ticket_sequences', 'alert_analyses', 'alerts', 'telemetry_samples', 'site_weather_samples', 'telemetry_daily', 'telemetry_device_daily', 'site_simulations', 'devices', 'sites', 'customers', 'refresh_tokens', 'refresh_token_families', 'files', 'users', 'roles']) {
      await ds.query(`DELETE FROM ${t} WHERE organization_id = ${org}`, [code]).catch(() => undefined);
    }
    await ds.query('DELETE FROM organizations WHERE code = ?', [code]).catch(() => undefined);
  }
  await app?.close();
});

describe('technicians', () => {
  it('OWNER creates a TECHNICIAN in its own org; the temporary password works once and is only in that response', async () => {
    const raw = await http.post('/api/v1/technicians').set(bearer(A.token)).send({ fullName: 'Cache', email: 'cache@pb.vn' }).expect(201);
    expect(raw.headers['cache-control']).toBe('no-store');
    expect(techA.temporaryPassword).toMatch(/^[A-Za-z0-9]{12}$/);
    expect(techA.technician).toMatchObject({ isActive: true, openTickets: 0 });
    const [u] = await ds.query('SELECT u.organization_id o, u.password_hash h, r.code c FROM users u JOIN roles r ON r.id = u.role_id WHERE u.id = ?', [techA.technician.id]);
    expect(String(u.o)).toBe(A.org);
    expect(u.c).toBe('TECHNICIAN');
    expect(u.h).not.toContain(techA.temporaryPassword);
    const me = (await http.get('/api/v1/auth/me').set(bearer(techLoginA)).expect(200)).body;
    expect(me.role).toBe('TECHNICIAN');
    const list = await http.get('/api/v1/technicians').set(bearer(A.token)).expect(200);
    expect(JSON.stringify(list.body)).not.toContain(techA.temporaryPassword);
    expect(list.body.map((t: { id: string }) => t.id)).toContain(techA.technician.id);
  });

  it('MANAGER may create; TECHNICIAN and VIEWER may not (403); duplicate email in the org is 409, the same email in another org is fine', async () => {
    await post(managerA.token, '/technicians', { fullName: 'KT quản lý tạo', email: 'qlt@pb.vn' }).expect(201);
    await post(techLoginA, '/technicians', { fullName: 'x', email: 'x@pb.vn' }).expect(403);
    await post(viewerA.token, '/technicians', { fullName: 'x', email: 'x@pb.vn' }).expect(403);
    await post(A.token, '/technicians', { fullName: 'Trùng', email: 'QLT@pb.vn' }).expect(409);
    await post(B.token, '/technicians', { fullName: 'Khác tổ chức', email: 'qlt@pb.vn' }).expect(201);
    await post(A.token, '/technicians', { fullName: '', email: 'bad' }).expect(400);
    await http.post('/api/v1/technicians').send({}).expect(401);
  });

  it('GET /technicians lists only the own org (never another tenant) and is readable by a VIEWER', async () => {
    const a = (await http.get('/api/v1/technicians').set(bearer(viewerA.token)).expect(200)).body as { id: string; fullName: string }[];
    const b = (await http.get('/api/v1/technicians').set(bearer(B.token)).expect(200)).body as { id: string }[];
    expect(a.some((t) => t.id === techA.technician.id)).toBe(true);
    expect(a.some((t) => b.some((x) => x.id === t.id))).toBe(false);
  });

  it('the technicians:write grant migration is idempotent and equals ROLE_PERMISSIONS', async () => {
    const qr = ds.createQueryRunner();
    await ds.query("UPDATE roles SET permissions = JSON_REMOVE(permissions, JSON_UNQUOTE(JSON_SEARCH(permissions, 'one', 'technicians:write'))) WHERE organization_id = ? AND code IN ('MANAGER', 'OWNER')", [B.org]);
    const mig = new TechniciansPermissions1796812621954();
    await mig.up(qr);
    await mig.up(qr);
    for (const role of Object.values(RoleCode)) {
      const [r] = await ds.query('SELECT permissions FROM roles WHERE organization_id = ? AND code = ?', [B.org, role]);
      const perms: string[] = typeof r.permissions === 'string' ? JSON.parse(r.permissions) : r.permissions;
      expect([...perms].sort()).toEqual([...ROLE_PERMISSIONS[role]].sort());
    }
    await qr.release();
  });
});

describe('create from an alert (idempotent)', () => {
  let t1: TicketDto;
  it('stores the alert, its latest persisted analysis and an inherited priority; code BT-YYMMDD-NNNN; history starts with "created"', async () => {
    const res = await post(A.token, '/tickets', { alertId: alertA.id, assigneeId: techA.technician.id, dueDate: '2026-06-20' }).expect(201);
    t1 = res.body;
    expect(t1).toMatchObject({ alertId: alertA.id, analysisId: analysisA.id, siteId: A.site.id, status: 'moi_tao', priority: alertA.severity, title: alertA.title, overdue: false });
    expect(t1.code).toMatch(/^BT-260615-\d{4}$/);
    expect(t1.assignee).toMatchObject({ id: techA.technician.id });
    expect(t1.customer).toMatchObject({ name: 'KH phiếu', contactName: 'Anh Ba' });
    expect(t1.alert).toMatchObject({ id: alertA.id, status: 'mo' });
    const d = await detail(A.token, t1.id);
    expect(d.events.map((e) => e.type)).toEqual(['created', 'assigned']);
    expect(d.events[0]).toMatchObject({ toStatus: 'moi_tao', fromStatus: null });
  });

  it('a repeat create for the same alert returns the SAME open ticket (200), no duplicate row', async () => {
    const again = await post(A.token, '/tickets', { alertId: alertA.id, title: 'Tiêu đề khác' }).expect(200);
    expect(again.body.id).toBe(t1.id);
    expect(again.body.title).toBe(t1.title);
    expect(await count('tickets WHERE alert_id = ?', [alertA.id])).toBe(1);
    expect(await count('ticket_events WHERE ticket_id = ?', [t1.id])).toBe(2);
  });

  it('concurrent creates for one alert -> exactly one 201, the rest 200 with the same id', async () => {
    const a2 = (await alertOf(A, (await mkSite(A)).id)).alert;
    const rs = await Promise.all(Array.from({ length: 6 }, () => post(A.token, '/tickets', { alertId: a2.id })));
    expect(rs.filter((r) => r.status === 201)).toHaveLength(1);
    expect(rs.filter((r) => r.status === 200)).toHaveLength(5);
    expect(new Set(rs.map((r) => r.body.id)).size).toBe(1);
    expect(await count('tickets WHERE alert_id = ?', [a2.id])).toBe(1);
  });

  it('concurrent creates (no alert) get unique, gap-free codes for the day', async () => {
    const rs = await Promise.all(Array.from({ length: 10 }, (_, i) => post(B.token, '/tickets', { siteId: B.site.id, title: `Đua mã ${i}` })));
    expect(rs.map((r) => r.status)).toEqual(Array(10).fill(201));
    const codes = rs.map((r) => r.body.code as string).sort();
    expect(new Set(codes).size).toBe(10);
    expect(codes[0]).toBe('BT-260615-0001');
    expect(codes[9]).toBe('BT-260615-0010');
  });

  it('codes restart per local day and per organization', async () => {
    NOW = new Date('2026-06-16T01:00:00Z'); // 08:00 on 16/06 local
    try {
      expect((await mkTicket(B)).code).toBe('BT-260616-0001');
      NOW = new Date('2026-06-15T16:59:59Z'); // still 15/06 local
      expect((await mkTicket(B)).code).toBe('BT-260615-0011');
    } finally { NOW = MONDAY; }
    expect((await mkTicket(A)).code).toMatch(/^BT-260615-\d{4}$/);
  });

  it('the 10 000th ticket of a day is refused (409) and the counter stays at 9999', async () => {
    const t = await signup();
    await ds.query("INSERT INTO ticket_sequences (organization_id, `day`, `last_value`) VALUES (?, '260615', 9999)", [t.org]);
    const r = await post(t.token, '/tickets', { siteId: t.site.id, title: 'Quá giới hạn' }).expect(409);
    expect(r.body.message).toBe('Đã đạt giới hạn 9999 phiếu bảo trì trong ngày');
    expect(Number((await ds.query("SELECT `last_value` v FROM ticket_sequences WHERE organization_id = ? AND `day` = '260615'", [t.org]))[0].v)).toBe(9999);
    expect(await count('tickets WHERE organization_id = ?', [t.org])).toBe(0);
  });

  it('validates the body: a site or an alert is required, a title when there is no alert, ids, dates, analysis without alert', async () => {
    await post(A.token, '/tickets', { title: 'Thiếu công trình' }).expect(400);
    await post(A.token, '/tickets', { siteId: A.site.id }).expect(400);
    await post(A.token, '/tickets', { siteId: 'abc', title: 'x' }).expect(400);
    await post(A.token, '/tickets', { siteId: A.site.id, title: 'x', dueDate: '2026-02-31' }).expect(400);
    await post(A.token, '/tickets', { siteId: A.site.id, title: 'x', priority: 'khan_cap' }).expect(400);
    await post(A.token, '/tickets', { siteId: A.site.id, title: 'x', analysisId: analysisA.id }).expect(400);
    await post(A.token, '/tickets', { siteId: A.site.id, title: 'x', assigneeId: null, checklist: [{ text: 'a' }] }).expect(400);
  });
});

describe('references are verified to the caller org', () => {
  it('siteId of another org -> 404', async () => {
    await post(A.token, '/tickets', { siteId: B.site.id, title: 'x' }).expect(404);
  });
  it('GET /tickets?siteId= scopes the summary (KPIs, byStatus, completedThisWeek) to that site, org-scoped', async () => {
    const t = await signup();
    const other = (await http.post('/api/v1/sites').set(bearer(t.token)).send({ customerId: t.customer, name: 'Công trình khác', capacityKwp: 10, connectorVendor: 'huawei_fusionsolar' }).expect(201)).body;
    const t1 = await mkTicket(t);
    await mkTicket(t, { siteId: other.id });
    await mkTicket(t, { siteId: other.id, title: 'Phiếu thứ hai' });
    await setStatus(t1.id, 'hoan_thanh'); await ds.query('UPDATE tickets SET completed_at = NOW() WHERE id = ?', [t1.id]);
    const sum = async (qs: string) => (await http.get(`/api/v1/tickets?pageSize=1${qs}`).set(bearer(t.token)).expect(200)).body.summary;
    const all = await sum('');
    expect(Object.values(all.byStatus).reduce((a: number, b) => a + (b as number), 0)).toBe(3);
    const mine = await sum(`&siteId=${t.site.id}`);
    expect(mine.byStatus).toMatchObject({ hoan_thanh: 1, moi_tao: 0 });
    expect(mine.completedThisWeek).toBe(1);
    const theirs = await sum(`&siteId=${other.id}`);
    expect(theirs.byStatus).toMatchObject({ moi_tao: 2, hoan_thanh: 0 });
    expect(theirs.completedThisWeek).toBe(0);
    expect(theirs.open).toBe(2);
  });
  it('a DRAFT site -> 409: no ticket row, no event, summary unchanged; fine after publish', async () => {
    const t = await signup();
    const sites = http;
    const draft = (await sites.post('/api/v1/sites').set(bearer(t.token)).send({ customerId: t.customer, name: 'Nháp phiếu', status: 'ban_nhap' }).expect(201)).body;
    const count = async () => Number((await ds.query('SELECT COUNT(*) n FROM tickets WHERE organization_id = (SELECT organization_id FROM sites WHERE id = ?)', [draft.id]))[0].n);
    const events = async () => Number((await ds.query('SELECT COUNT(*) n FROM ticket_events WHERE organization_id = (SELECT organization_id FROM sites WHERE id = ?)', [draft.id]))[0].n);
    const summary = async () => JSON.stringify((await http.get('/api/v1/dashboard').set(bearer(t.token)).expect(200)).body.tickets);
    const [c0, e0, s0] = [await count(), await events(), await summary()];
    const res = await post(t.token, '/tickets', { siteId: draft.id, title: 'x' }).expect(409);
    expect(res.body.message).toContain('bản nháp');
    expect([await count(), await events(), await summary()]).toEqual([c0, e0, s0]);
  });
  it('alertId of another org -> 404', async () => {
    const other = (await alertOf(B)).alert;
    await post(A.token, '/tickets', { alertId: other.id }).expect(404);
  });
  it('analysisId of another org -> 404', async () => {
    const other = (await alertOf(B)).analysis;
    await post(A.token, '/tickets', { siteId: A.site.id, alertId: alertA.id, analysisId: other.id }).expect(404);
  });
  it('analysisId of ANOTHER alert of the same org -> 404 (must belong to that alert)', async () => {
    const t = await signup();
    const first = await alertOf(t);
    const second = await alertOf(t, (await mkSite(t)).id);
    await post(t.token, '/tickets', { alertId: first.alert.id, analysisId: second.analysis.id }).expect(404);
    await post(t.token, '/tickets', { alertId: first.alert.id, analysisId: first.analysis.id }).expect(201);
  });
  it('assigneeId of another org -> 404; a VIEWER or an inactive user of the own org -> 400', async () => {
    const foreign = await mkTech(B);
    await post(A.token, '/tickets', { siteId: A.site.id, title: 'x', assigneeId: foreign.technician.id }).expect(404);
    await post(A.token, '/tickets', { siteId: A.site.id, title: 'x', assigneeId: viewerA.id }).expect(400);
    const inactive = await mkUser(A, RoleCode.TECHNICIAN, { active: false }).catch(() => null);
    expect(inactive).toBeNull(); // an inactive account cannot even log in
    const [r] = await ds.query("SELECT id FROM roles WHERE organization_id = ? AND code = 'TECHNICIAN'", [A.org]);
    const ins = await ds.query("INSERT INTO users (organization_id, email, password_hash, full_name, role_id, is_active) VALUES (?, 'off@pb.vn', 'x', 'Nghỉ việc', ?, 0)", [A.org, r.id]);
    const res = await post(A.token, '/tickets', { siteId: A.site.id, title: 'x', assigneeId: String(ins.insertId) }).expect(400);
    expect(res.body.message).toContain('không thể được giao');
  });
  it('reading, patching and moving a ticket of another org -> 404; a malformed id -> 404', async () => {
    const tb = await mkTicket(B);
    await http.get(`/api/v1/tickets/${tb.id}`).set(bearer(A.token)).expect(404);
    await http.patch(`/api/v1/tickets/${tb.id}`).set(bearer(A.token)).send({ notes: 'x' }).expect(404);
    await post(A.token, `/tickets/${tb.id}/status`, { status: 'dang_xu_ly' }).expect(404);
    await http.get('/api/v1/tickets/abc').set(bearer(A.token)).expect(404);
    const listed = (await http.get('/api/v1/tickets?pageSize=100').set(bearer(A.token)).expect(200)).body.items as TicketDto[];
    expect(listed.some((t) => t.id === tb.id)).toBe(false);
  });
  it('PATCH assigneeId of another org -> 404', async () => {
    const foreign = await mkTech(B);
    const t = await mkTicket(A);
    await http.patch(`/api/v1/tickets/${t.id}`).set(bearer(A.token)).send({ assigneeId: foreign.technician.id }).expect(404);
  });
});

describe('status transitions (server-validated, Vietnamese 409)', () => {
  it('the full matrix: exactly the allowed moves succeed, every other pair is 409', async () => {
    // Independent literal (does not import TICKET_TRANSITIONS): from -> allowed targets.
    const ALLOWED: Record<string, string[]> = {
      moi_tao: ['dang_xu_ly'],
      dang_xu_ly: ['cho_khach_xac_nhan'],
      cho_khach_xac_nhan: ['dang_xu_ly', 'hoan_thanh'],
      hoan_thanh: [],
    };
    const STATES = ['moi_tao', 'dang_xu_ly', 'cho_khach_xac_nhan', 'hoan_thanh'] as TicketStatus[];
    expect(STATES).toEqual([...TICKET_STATUSES]);
    for (const from of STATES) {
      for (const to of STATES) {
        const t = await mkTicket(A, { assigneeId: techA.technician.id });
        await setStatus(t.id, from);
        const res = await post(A.token, `/tickets/${t.id}/status`, { status: to, note: 'ghi chú' });
        if (ALLOWED[from].includes(to)) expect([from, to, res.status]).toEqual([from, to, 200]);
        else {
          expect([from, to, res.status]).toEqual([from, to, 409]);
          expect(res.body.message).toMatch(/Phiếu|Không thể/);
          expect((await detail(A.token, t.id)).status).toBe(from);
        }
      }
    }
  });

  it('forward path, history with actor/note/time, the customer rejection loop, completion stamp', async () => {
    const t = await mkTicket(A, { assigneeId: techA.technician.id });
    const s = (status: string, note?: string) => post(A.token, `/tickets/${t.id}/status`, { status, note });
    await s('cho_khach_xac_nhan').expect(409);
    await s('hoan_thanh').expect(409);
    await s('dang_xu_ly', 'Bắt đầu').expect(200);
    await s('cho_khach_xac_nhan', 'Đã thay inverter').expect(200);
    await s('dang_xu_ly').expect(400); // the rejection needs a reason
    await s('dang_xu_ly', 'Khách chưa hài lòng').expect(200);
    await s('cho_khach_xac_nhan', 'Đã xử lý lại').expect(200);
    const done = (await s('hoan_thanh', 'Khách xác nhận').expect(200)).body as TicketDto;
    expect(done.completedAt).toBe(MONDAY.toISOString());
    const d = await detail(A.token, t.id);
    expect(d.events.filter((e) => e.type === 'status_changed').map((e) => `${e.fromStatus}>${e.toStatus}`)).toEqual([
      'moi_tao>dang_xu_ly', 'dang_xu_ly>cho_khach_xac_nhan', 'cho_khach_xac_nhan>dang_xu_ly', 'dang_xu_ly>cho_khach_xac_nhan', 'cho_khach_xac_nhan>hoan_thanh',
    ]);
    expect(d.events.find((e) => e.type === 'status_changed')).toMatchObject({ note: 'Bắt đầu', actor: { fullName: 'Chủ' } });
    expect(d.events.every((e) => !!e.at)).toBe(true);
    const out = await s('dang_xu_ly', 'mở lại').expect(409); // no way out of hoan_thanh
    expect(out.body.message).toBe('Phiếu đã hoàn thành, không thể đổi trạng thái');
    await s('bogus').expect(400);
  });

  it('starting work needs an assignee (409)', async () => {
    const t = await mkTicket(A);
    const r = await post(A.token, `/tickets/${t.id}/status`, { status: 'dang_xu_ly' }).expect(409);
    expect(r.body.message).toContain('phân công');
  });

  it('concurrent identical moves: one wins, the other is a 409; one history row', async () => {
    const t = await mkTicket(A, { assigneeId: techA.technician.id });
    const rs = await Promise.all([post(A.token, `/tickets/${t.id}/status`, { status: 'dang_xu_ly' }), post(A.token, `/tickets/${t.id}/status`, { status: 'dang_xu_ly' })]);
    expect(rs.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(await count("ticket_events WHERE ticket_id = ? AND type = 'status_changed'", [t.id])).toBe(1);
  });

  it('completing the ticket resolves its alert (da_xu_ly); re-detection does not reopen it; a new ticket for it is refused', async () => {
    const t = await signup();
    const { alert } = await alertOf(t);
    const tech = await mkTech(t);
    const tk = (await post(t.token, '/tickets', { alertId: alert.id, assigneeId: tech.technician.id }).expect(201)).body as TicketDto;
    for (const s of ['dang_xu_ly', 'cho_khach_xac_nhan']) await post(t.token, `/tickets/${tk.id}/status`, { status: s }).expect(200);
    expect((await http.get(`/api/v1/alerts/${alert.id}`).set(bearer(t.token)).expect(200)).body.status).toBe('mo');
    await post(t.token, `/tickets/${tk.id}/status`, { status: 'hoan_thanh' }).expect(200);
    expect((await http.get(`/api/v1/alerts/${alert.id}`).set(bearer(t.token)).expect(200)).body.status).toBe('da_xu_ly');
    expect((await detail(t.token, tk.id)).alert).toMatchObject({ status: 'da_xu_ly' });
    await post(t.token, '/tickets', { alertId: alert.id }).expect(409);
    // Detection really runs again after completion (cooldown is 0 in this suite).
    const again = (await http.post(`/api/v1/sites/${t.site.id}/detect`).set(bearer(t.token)).expect(200)).body as DetectResult;
    expect(again.created).toEqual([]);
    expect((await http.get(`/api/v1/alerts/${alert.id}`).set(bearer(t.token)).expect(200)).body.status).toBe('da_xu_ly');
    expect(await count('tickets WHERE alert_id = ? AND status <> ?', [alert.id, 'hoan_thanh'])).toBe(0);
    expect(await count('tickets WHERE alert_id = ?', [alert.id])).toBe(1);
    const [row] = await ds.query('SELECT open_alert_id o FROM tickets WHERE id = ?', [tk.id]);
    expect(row.o).toBeNull();
  });
});

describe('PATCH (fields only)', () => {
  it('updates fields, ignores status/organization/code, writes an "assigned" event on a reassignment, can clear nullable fields', async () => {
    const t = await mkTicket(A);
    const body = { title: 'Tiêu đề mới', priority: 'cao', notes: 'Ghi chú', issue: 'Mô tả', dueDate: '2026-06-30', checklist: [{ text: 'Đo điện áp', done: true }], assigneeId: techA.technician.id, status: 'hoan_thanh', organizationId: B.org, code: 'HACK', completedAt: '2020-01-01' };
    const res = await http.patch(`/api/v1/tickets/${t.id}`).set(bearer(A.token)).send(body).expect(200);
    expect(res.body).toMatchObject({ title: 'Tiêu đề mới', priority: 'cao', notes: 'Ghi chú', issue: 'Mô tả', dueDate: '2026-06-30', status: 'moi_tao', code: t.code, completedAt: null });
    expect(res.body.checklist).toEqual([{ text: 'Đo điện áp', done: true }]);
    expect(res.body.assignee.id).toBe(techA.technician.id);
    const [row] = await ds.query('SELECT organization_id o FROM tickets WHERE id = ?', [t.id]);
    expect(String(row.o)).toBe(A.org);
    const cleared = (await http.patch(`/api/v1/tickets/${t.id}`).set(bearer(A.token)).send({ assigneeId: null, dueDate: null, notes: null }).expect(200)).body;
    expect(cleared).toMatchObject({ assignee: null, dueDate: null, notes: null });
    expect((await detail(A.token, t.id)).events.map((e) => e.type)).toEqual(['created', 'assigned', 'assigned']);
    await http.patch(`/api/v1/tickets/${t.id}`).set(bearer(A.token)).send({ title: null }).expect(400);
    await http.patch(`/api/v1/tickets/${t.id}`).set(bearer(A.token)).send({ priority: 'x' }).expect(400);
  });
  it('a completed ticket is read-only (409)', async () => {
    const t = await mkTicket(A);
    await setStatus(t.id, 'hoan_thanh');
    await http.patch(`/api/v1/tickets/${t.id}`).set(bearer(A.token)).send({ notes: 'x' }).expect(409);
  });
});

describe('permissions', () => {
  it('401 without a token', async () => {
    await http.get('/api/v1/tickets').expect(401);
    await http.post('/api/v1/tickets').send({}).expect(401);
  });
  it('a VIEWER reads but gets 403 on every write', async () => {
    const t = await mkTicket(A, { assigneeId: techA.technician.id });
    await http.get('/api/v1/tickets').set(bearer(viewerA.token)).expect(200);
    await http.get(`/api/v1/tickets/${t.id}`).set(bearer(viewerA.token)).expect(200);
    await post(viewerA.token, '/tickets', { siteId: A.site.id, title: 'x' }).expect(403);
    await http.patch(`/api/v1/tickets/${t.id}`).set(bearer(viewerA.token)).send({ notes: 'x' }).expect(403);
    await post(viewerA.token, `/tickets/${t.id}/status`, { status: 'dang_xu_ly' }).expect(403);
  });
  it('a TECHNICIAN moves only tickets assigned to them, edits only notes/checklist, and cannot create', async () => {
    const mine = await mkTicket(A, { assigneeId: techA.technician.id });
    const other = await mkTicket(A, { assigneeId: managerA.id });
    const none = await mkTicket(A);
    await post(techLoginA, `/tickets/${other.id}/status`, { status: 'dang_xu_ly' }).expect(403);
    await post(techLoginA, `/tickets/${none.id}/status`, { status: 'dang_xu_ly' }).expect(403);
    await http.patch(`/api/v1/tickets/${other.id}`).set(bearer(techLoginA)).send({ notes: 'x' }).expect(403);
    expect((await detail(A.token, other.id)).status).toBe('moi_tao');
    await post(techLoginA, `/tickets/${mine.id}/status`, { status: 'dang_xu_ly' }).expect(200);
    await post(techLoginA, `/tickets/${mine.id}/status`, { status: 'cho_khach_xac_nhan', note: 'Xong' }).expect(200);
    await http.patch(`/api/v1/tickets/${mine.id}`).set(bearer(techLoginA)).send({ notes: 'Đã thay quạt', checklist: [{ text: 'a', done: true }] }).expect(200);
    await http.patch(`/api/v1/tickets/${mine.id}`).set(bearer(techLoginA)).send({ title: 'đổi tên' }).expect(403);
    await http.patch(`/api/v1/tickets/${mine.id}`).set(bearer(techLoginA)).send({ assigneeId: managerA.id }).expect(403);
    await post(techLoginA, '/tickets', { siteId: A.site.id, title: 'x' }).expect(403);
    const d = await detail(techLoginA, mine.id);
    expect(d.events.at(-1)).toMatchObject({ actor: { id: techA.technician.id } });
  });
});

describe('list, filters and KPI (UTC+7)', () => {
  let L: Tenant;
  let techL: CreateTechnicianResponse;
  beforeAll(async () => {
    L = await signup();
    techL = await mkTech(L);
  });
  it('an empty org has zero KPIs; the dashboard ticket counters come from the DB', async () => {
    const r = (await http.get('/api/v1/tickets').set(bearer(L.token)).expect(200)).body;
    expect(r).toMatchObject({ items: [], total: 0, summary: { open: 0, inProgress: 0, overdue: 0, completedThisWeek: 0 } });
    expect((await http.get('/api/v1/dashboard').set(bearer(L.token)).expect(200)).body.tickets).toEqual({ open: 0, inProgress: 0, overdue: 0, completedThisWeek: 0 });
  });
  it('filters, search (LIKE-escaped), sort, pagination and the KPI numbers', async () => {
    const a = await mkTicket(L, { title: 'Quạt 100% hỏng', priority: 'cao', assigneeId: techL.technician.id, dueDate: '2026-06-14' }); // overdue
    const b = await mkTicket(L, { title: 'Vệ sinh tấm pin', priority: 'thap', dueDate: '2026-06-15' }); // due today: not overdue
    const c = await mkTicket(L, { title: 'Thay dây DC', priority: 'trung_binh', assigneeId: techL.technician.id });
    await post(L.token, `/tickets/${c.id}/status`, { status: 'dang_xu_ly' }).expect(200);
    await post(L.token, `/tickets/${c.id}/status`, { status: 'cho_khach_xac_nhan' }).expect(200);
    await post(L.token, `/tickets/${c.id}/status`, { status: 'hoan_thanh' }).expect(200); // completed Monday 16:00 local -> this week
    await post(L.token, `/tickets/${a.id}/status`, { status: 'dang_xu_ly' }).expect(200);
    const get = async (qs: string) => (await http.get(`/api/v1/tickets?${qs}`).set(bearer(L.token)).expect(200)).body;
    const all = await get('');
    expect(all.total).toBe(3);
    expect(all.summary).toMatchObject({ open: 2, inProgress: 1, overdue: 1, completedThisWeek: 1, byStatus: { moi_tao: 1, dang_xu_ly: 1, cho_khach_xac_nhan: 0, hoan_thanh: 1 } });
    expect(all.items.find((t: TicketDto) => t.id === a.id).overdue).toBe(true);
    expect(all.items.find((t: TicketDto) => t.id === b.id).overdue).toBe(false);
    expect((await get('status=dang_xu_ly')).items.map((t: TicketDto) => t.id)).toEqual([a.id]);
    expect((await get('priority=thap')).items.map((t: TicketDto) => t.id)).toEqual([b.id]);
    expect((await get(`assigneeId=${techL.technician.id}`)).total).toBe(2);
    expect((await get(`siteId=${L.site.id}`)).total).toBe(3);
    expect((await get('siteId=999999999')).total).toBe(0);
    expect((await get('q=100%25')).items.map((t: TicketDto) => t.id)).toEqual([a.id]);
    expect((await get('q=%25')).items.map((t: TicketDto) => t.id)).toEqual([a.id]);
    expect((await get(`q=${encodeURIComponent(a.code)}`)).items.map((t: TicketDto) => t.id)).toEqual([a.id]);
    expect((await get('q=Site')).total).toBe(3); // matches the site name
    expect((await get('sort=dueDate&order=asc&pageSize=2')).items).toHaveLength(2);
    expect((await get('pageSize=2&page=2')).items).toHaveLength(1);
    await http.get('/api/v1/tickets?status=bogus').set(bearer(L.token)).expect(400);
    await http.get('/api/v1/tickets?pageSize=1000').set(bearer(L.token)).expect(400);
    const dash = (await http.get('/api/v1/dashboard').set(bearer(L.token)).expect(200)).body;
    expect(dash.tickets).toEqual({ open: 2, inProgress: 1, overdue: 1, completedThisWeek: 1 });
    expect((await http.get('/api/v1/technicians').set(bearer(L.token)).expect(200)).body[0].openTickets).toBe(1);
  });
  it('"completed this week" starts Monday 00:00 UTC+7 (Sunday completions drop out the next day)', async () => {
    NOW = new Date('2026-06-14T16:30:00Z'); // Sunday 14/06 23:30 local
    const sum = async () => (await http.get('/api/v1/tickets').set(bearer(L.token)).expect(200)).body.summary.completedThisWeek as number;
    const base = await sum();
    const t = await mkTicket(L, { assigneeId: techL.technician.id });
    for (const s of ['dang_xu_ly', 'cho_khach_xac_nhan', 'hoan_thanh']) await post(L.token, `/tickets/${t.id}/status`, { status: s }).expect(200);
    expect(await sum()).toBe(base + 1); // Sunday 23:30 still belongs to the week that started on 08/06
    NOW = new Date('2026-06-14T17:00:00Z'); // Monday 15/06 00:00 local: a new week, the Sunday completion is out
    expect(await sum()).toBe(base);
    NOW = MONDAY;
    expect(await sum()).toBe(base);
  });
});

describe('realtime', () => {
  const connect = (token: string) => new Promise<Socket>((res, rej) => {
    const s = io(`${url}/realtime`, { auth: { token }, transports: ['websocket'], reconnection: false });
    sockets.push(s);
    s.on('connect', () => res(s));
    s.on('connect_error', rej);
  });
  it('ticket.created / status_changed / updated and alert.updated reach ONLY the owner org\'s sockets', async () => {
    const t = await signup();
    const other = await signup();
    const sa = await connect(t.token);
    const so = await connect(other.token);
    const got: Record<string, { ticket?: TicketDto; alert?: AlertDto; from?: string; to?: string }[]> = {};
    const leaked: string[] = [];
    for (const ev of ['ticket.created', 'ticket.updated', 'ticket.status_changed', 'alert.updated']) {
      sa.on(ev, (p) => { (got[ev] ??= []).push(p); });
      so.on(ev, () => leaked.push(ev));
    }
    const { alert } = await alertOf(t);
    const tech = await mkTech(t);
    const tk = (await post(t.token, '/tickets', { alertId: alert.id, assigneeId: tech.technician.id }).expect(201)).body as TicketDto;
    await http.patch(`/api/v1/tickets/${tk.id}`).set(bearer(t.token)).send({ notes: 'cập nhật' }).expect(200);
    for (const s of ['dang_xu_ly', 'cho_khach_xac_nhan', 'hoan_thanh']) await post(t.token, `/tickets/${tk.id}/status`, { status: s }).expect(200);
    await post(t.token, '/tickets', { alertId: alert.id }).expect(409);
    await new Promise((r) => setTimeout(r, 400));
    expect(got['ticket.created']).toHaveLength(1);
    expect(got['ticket.created'][0].ticket).toMatchObject({ id: tk.id, code: tk.code, status: 'moi_tao' });
    expect(got['ticket.updated']).toHaveLength(1);
    expect(got['ticket.updated'][0].ticket).toMatchObject({ notes: 'cập nhật' });
    expect(got['ticket.status_changed'].map((e) => `${e.from}>${e.to}`)).toEqual(['moi_tao>dang_xu_ly', 'dang_xu_ly>cho_khach_xac_nhan', 'cho_khach_xac_nhan>hoan_thanh']);
    expect(got['alert.updated']).toHaveLength(1);
    expect(got['alert.updated'][0].alert).toMatchObject({ id: alert.id, status: 'da_xu_ly' });
    expect(leaked).toEqual([]);
  });
});

describe('new organization, no seed data: the whole flow', () => {
  it('signup -> customer -> site -> detect -> analysis -> technician -> ticket -> track -> complete', async () => {
    const t = await signup(); // signup + customer + site (+ telemetry)
    const { alert, analysis } = await alertOf(t);
    expect(analysis.cause).toBeTruthy();
    const tech = await mkTech(t, 'Phạm Văn Kỹ');
    const techToken = await login(t.code, tech.technician.email, tech.temporaryPassword);
    const tk = (await post(t.token, '/tickets', { alertId: alert.id, assigneeId: tech.technician.id }).expect(201)).body as TicketDto;
    expect(tk.analysisId).toBe(analysis.id);
    await post(techToken, `/tickets/${tk.id}/status`, { status: 'dang_xu_ly', note: 'Đang đến công trình' }).expect(200);
    await post(techToken, `/tickets/${tk.id}/status`, { status: 'cho_khach_xac_nhan', note: 'Đã thay quạt tản nhiệt' }).expect(200);
    await post(t.token, `/tickets/${tk.id}/status`, { status: 'hoan_thanh', note: 'Khách xác nhận' }).expect(200);
    const d = await detail(t.token, tk.id);
    expect(d).toMatchObject({ status: 'hoan_thanh', alert: { status: 'da_xu_ly' }, assignee: { fullName: 'Phạm Văn Kỹ' } });
    expect(d.events).toHaveLength(5);
    const dash = (await http.get('/api/v1/dashboard').set(bearer(t.token)).expect(200)).body;
    expect(dash.tickets).toEqual({ open: 0, inProgress: 0, overdue: 0, completedThisWeek: 1 });
    expect(dash.kpis.openIncidents).toBe(0);
  }, 60000);
});

describe('the in-memory demo handlers are gone', () => {
  it('DTSOLAR tickets/technicians come from MySQL (read-only check); no simulated flag on the list', async () => {
    const dt = await login('DTSOLAR', 'admin@dtsolar.vn');
    const r = (await http.get('/api/v1/tickets').set(bearer(dt)).expect(200)).body;
    expect(r).toHaveProperty('summary.byStatus');
    expect(Array.isArray(r.items)).toBe(true);
    expect(Array.isArray((await http.get('/api/v1/technicians').set(bearer(dt)).expect(200)).body)).toBe(true);
    for (const id of ['tk-001', 'plant-1']) await http.get(`/api/v1/tickets/${id}`).set(bearer(dt)).expect(404);
  });
});
