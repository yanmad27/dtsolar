import 'reflect-metadata';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import * as bcrypt from 'bcryptjs';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { RoleCode, type TicketDto, type TicketStatus } from '@dt/shared';
import { loadEnv } from '../src/config/env';
import { Clock } from '../src/core/clock';
import { bearer } from './helpers';

loadEnv();
const STORAGE = mkdtempSync(join(tmpdir(), 'dt-tickets-kpi-'));
process.env.STORAGE_ROOT = STORAGE;

let app: INestApplication;
let http: ReturnType<typeof request>;
let ds: DataSource;
const created: string[] = [];
/** VN wall time -> UTC. */
const vn = (s: string): Date => new Date(`${s.replace(' ', 'T')}:00+07:00`);
const utc = (s: string): Date => new Date(s);
/** "Today" for the org = Tuesday 16/06/2026 12:45 VN. */
let NOW = vn('2026-06-16 12:45');

interface Org { token: string; org: string; code: string; site: string; customer: string }
const login = async (code: string, email: string) =>
  (await http.post('/api/v1/auth/login').send({ organizationCode: code, email, password: 'demo123' }).expect(200)).body.accessToken as string;

async function mkOrg(): Promise<Org> {
  const code = `KP${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`.toUpperCase(); created.push(code);
  const token = (await http.post('/api/v1/auth/signup').send({ organizationName: 'Công ty KPI', organizationCode: code, fullName: 'Chủ', email: 'o@kpi.vn', password: 'matkhau123' }).expect(201)).body.accessToken as string;
  const org = String((await ds.query('SELECT id FROM organizations WHERE code = $1', [code]))[0].id);
  const customer = (await http.post('/api/v1/customers').set(bearer(token)).send({
    name: 'KH liên hệ', contactName: 'Trần Quốc Bảo', contactSalutation: 'Anh', contactTitle: 'Giám đốc kỹ thuật', phone: '0912 345 678', email: 'bao.tran@dtsolar.com.vn',
  }).expect(201)).body.id as string;
  const site = (await http.post('/api/v1/sites').set(bearer(token)).send({
    customerId: customer, name: `Nhà máy Hòa Phát ${code}`, capacityKwp: 300, connectorVendor: 'growatt', simulationProfile: 'output_drop',
    devices: [{ type: 'inverter', vendor: 'growatt', serial: `SN-${code}`, ratedKw: 100 }],
  }).expect(201)).body.id as string;
  return { token, org, code, site, customer };
}
async function mkUser(o: Org, role: RoleCode, fullName: string): Promise<{ id: string; token: string }> {
  const email = `${role.toLowerCase()}-${Math.random().toString(36).slice(2, 8)}@kpi.vn`;
  const [r] = await ds.query('SELECT id FROM roles WHERE organization_id = $1 AND code = $2', [o.org, role]);
  const ins = await ds.query('INSERT INTO users (organization_id, email, password_hash, full_name, role_id, is_active) VALUES ($1, $2, $3, $4, $5, true) RETURNING id', [o.org, email, await bcrypt.hash('demo123', 4), fullName, r.id]);
  return { id: String(ins[0].id), token: await login(o.code, email) };
}

interface Fx {
  key: string; created: Date; due?: string; status: TicketStatus; completed?: Date; assignee?: string; title?: string; issue?: string; updated?: Date;
  /** status history after creation: [toStatus, at] */
  moves?: [TicketStatus, Date][];
}
/** Hand-built ticket + ticket_events (what a real history leaves behind). */
async function build(o: Org, fx: Fx): Promise<string> {
  const ins = await ds.query(
    'INSERT INTO tickets (organization_id, code, site_id, title, issue, priority, status, assignee_id, due_date, completed_at, created_at, updated_at, checklist) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING id',
    [o.org, `BT-${fx.key}`, o.site, fx.title ?? `Phiếu ${fx.key}`, fx.issue ?? null, 'trung_binh', fx.status, fx.assignee ?? null, fx.due ?? null, fx.completed ?? null, fx.created, fx.updated ?? fx.created, '[]'],
  );
  const id = String(ins[0].id);
  const ev = (type: string, from: string | null, to: string | null, at: Date) =>
    ds.query('INSERT INTO ticket_events (organization_id, ticket_id, type, from_status, to_status, created_at, updated_at) VALUES ($1,$2,$3,$4,$5,$6,$7)', [o.org, id, type, from, to, at, at]);
  await ev('created', null, 'moi_tao', fx.created);
  let prev: TicketStatus = 'moi_tao';
  for (const [to, at] of fx.moves ?? []) { await ev('status_changed', prev, to, at); prev = to; }
  return id;
}

beforeAll(async () => {
  process.env.AUTH_THROTTLE_LIMIT = '1000';
  const { AppModule } = await import('../src/app.module');
  const { setupApp } = await import('../src/app.setup');
  const mod = await Test.createTestingModule({ imports: [AppModule] }).overrideProvider(Clock).useValue({ now: () => NOW, snapshotNow: async () => NOW, demoNow: async () => null }).compile();
  app = mod.createNestApplication();
  setupApp(app);
  await app.init();
  await app.listen(0, '127.0.0.1'); // #112: loopback-only, see test/env.ts
  ds = app.get(DataSource);
  http = request(app.getHttpServer());
}, 120000);

afterAll(async () => {
  for (const code of created) {
    const org = '(SELECT id FROM organizations WHERE code = $1)';
    for (const t of ['ticket_events', 'tickets', 'ticket_sequences', 'telemetry_samples', 'site_weather_samples', 'telemetry_daily', 'telemetry_device_daily', 'site_simulations', 'devices', 'sites', 'customers', 'refresh_tokens', 'refresh_token_families', 'files', 'users', 'roles']) {
      await ds.query(`DELETE FROM ${t} WHERE organization_id = ${org}`, [code]).catch(() => undefined);
    }
    await ds.query('DELETE FROM organizations WHERE code = $1', [code]).catch(() => undefined);
  }
  await app?.close();
  rmSync(STORAGE, { recursive: true, force: true });
});

/**
 * Window (header range 09/06 – 14/06 inclusive): from=2026-06-09 (= 2026-06-08T17:00Z), to=2026-06-15 exclusive (= 2026-06-14T17:00Z).
 * Previous window (same length, 6 days): 03/06 – 08/06 = [2026-06-02T17:00Z, 2026-06-08T17:00Z). Today is 16/06, so the snapshots are taken at
 * T = window end (events AT T count; "today" = VN date of T: 15/06 for the current window, 09/06 for the previous one).
 */
const FROM = '2026-06-09';
const TO = '2026-06-15';
const EDGE_FROM = utc('2026-06-08T17:00:00Z');
const EDGE_TO = utc('2026-06-14T17:00:00Z');

describe('KPI snapshots rebuilt from ticket_events + board range', () => {
  let o: Org;
  let tech: { id: string; token: string };
  const ids: Record<string, string> = {};
  beforeAll(async () => {
    o = await mkOrg();
    tech = await mkUser(o, RoleCode.TECHNICIAN, 'Lê Văn Kỹ Thuật');
    const F: Fx[] = [
      // open in both snapshots, nothing changes, due later
      { key: 'T1', created: vn('2026-06-04 09:00'), status: 'moi_tao', due: '2026-06-20' },
      // in progress in both, overdue in both
      { key: 'T2', created: vn('2026-06-04 09:00'), status: 'dang_xu_ly', due: '2026-06-04', assignee: tech.id, moves: [['dang_xu_ly', vn('2026-06-05 09:00')]] },
      // previous: waiting for the customer (open, not in progress, overdue); completed inside the current window
      { key: 'T3', created: vn('2026-06-04 09:00'), status: 'hoan_thanh', due: '2026-06-06', completed: vn('2026-06-10 10:00'),
        moves: [['dang_xu_ly', vn('2026-06-05 09:00')], ['cho_khach_xac_nhan', vn('2026-06-07 09:00')], ['hoan_thanh', vn('2026-06-10 10:00')]] },
      // created inside the window, overdue at the end of it (due 13/06 < 14/06)
      { key: 'T4', created: vn('2026-06-10 10:00'), status: 'moi_tao', due: '2026-06-13', title: 'Thay quạt tản nhiệt', issue: 'Tiếng ồn bất thường ở inverter 3', updated: vn('2026-06-10 11:00') },
      // due 14/06 < 15/06 (VN date of T): overdue at the current snapshot
      { key: 'T5', created: vn('2026-06-12 08:00'), status: 'dang_xu_ly', due: '2026-06-14', assignee: tech.id, moves: [['dang_xu_ly', vn('2026-06-13 08:00')]], updated: vn('2026-06-13 08:00') },
      // created at exactly VN midnight of `from` (an event AT T counts): present in the previous snapshot too
      { key: 'T6', created: EDGE_FROM, status: 'moi_tao', due: '2026-06-07', updated: vn('2026-06-09 09:00') },
      // created 1 s before `from`; the move to in-progress happens exactly AT `from` => already in progress in the previous snapshot
      { key: 'T7', created: utc('2026-06-08T16:59:59Z'), status: 'dang_xu_ly', moves: [['dang_xu_ly', EDGE_FROM]], assignee: tech.id },
      // completed 1 s before `to`: counted
      { key: 'T8', created: vn('2026-06-11 09:00'), status: 'hoan_thanh', due: '2026-06-12', completed: utc('2026-06-14T16:59:59Z'), updated: utc('2026-06-14T16:59:59Z'),
        moves: [['dang_xu_ly', vn('2026-06-12 09:00')], ['cho_khach_xac_nhan', vn('2026-06-13 09:00')], ['hoan_thanh', utc('2026-06-14T16:59:59Z')]] },
      // completed exactly AT `to`: not in the window flow (to exclusive), but the snapshot at T includes the event => already closed
      { key: 'T9', created: vn('2026-06-11 09:00'), status: 'hoan_thanh', due: '2026-06-10', completed: EDGE_TO,
        moves: [['dang_xu_ly', vn('2026-06-12 09:00')], ['cho_khach_xac_nhan', vn('2026-06-13 09:00')], ['hoan_thanh', EDGE_TO]] },
      // completed inside the previous window
      { key: 'T10', created: vn('2026-06-03 09:00'), status: 'hoan_thanh', due: '2026-06-05', completed: vn('2026-06-06 10:00'),
        moves: [['dang_xu_ly', vn('2026-06-04 09:00')], ['cho_khach_xac_nhan', vn('2026-06-05 09:00')], ['hoan_thanh', vn('2026-06-06 10:00')]] },
      // created after the window
      { key: 'T11', created: vn('2026-06-15 08:00'), status: 'moi_tao', due: '2026-06-01' },
    ];
    for (const f of F) ids[f.key] = await build(o, f);
    // another tenant's open ticket must never leak into the numbers
    const other = await mkOrg();
    await build(other, { key: 'X1', created: vn('2026-06-10 09:00'), status: 'moi_tao', due: '2026-06-01' });
  }, 120000);

  const get = async (qs: string, token = o.token) => (await http.get(`/api/v1/tickets?${qs}`).set(bearer(token)).expect(200)).body;
  const keys = (items: TicketDto[]) => items.map((t) => t.code.replace('BT-', ''));

  it('current and previous KPIs: snapshots at both window ends, strict overdue, completed as a flow, VN-midnight edges', async () => {
    const r = await get(`from=${FROM}&to=${TO}`);
    // current @ T=2026-06-14T17:00Z (VN date 15/06, events AT T count): open T1 T2 T4 T5 T6 T7; in progress T2 T5 T7; overdue T2 T4 T5 T6
    // (T1 due later; T9 closed by its event AT T); completed flow [from, to): T3 T8 (T9 completes exactly AT `to`: out)
    expect(r.summary).toMatchObject({ open: 6, inProgress: 3, overdue: 4, completed: 2 });
    // previous @ T=2026-06-08T17:00Z (VN date 09/06): open T1 T2 T3 T6 T7 (T6 created AT T, T7 moved AT T); in progress T2 T7; overdue T2 T3 T6; completed T10
    expect(r.summary.previous).toEqual({ open: 5, inProgress: 2, overdue: 3, completed: 1 });
    expect(r.summary.range).toEqual({ from: EDGE_FROM.toISOString(), to: EDGE_TO.toISOString(), previousFrom: '2026-06-02T17:00:00.000Z' });
  });

  it('board: open tickets created in the range + completed tickets completed in it; ordered by updated_at desc', async () => {
    const r = await get(`from=${FROM}&to=${TO}&pageSize=50`);
    expect(r.total).toBe(5);
    expect(new Set(keys(r.items))).toEqual(new Set(['T3', 'T4', 'T5', 'T6', 'T8'])); // T7 created before, T9 completed AT `to`, T11 after
    expect(r.summary.byStatus).toEqual({ moi_tao: 2, dang_xu_ly: 1, cho_khach_xac_nhan: 0, hoan_thanh: 2 });
    const upd = r.items.map((t: TicketDto) => t.updatedAt);
    expect(upd).toEqual([...upd].sort().reverse());
    expect(keys(r.items)[0]).toBe('T8'); // updated_at = completion, the latest
  });

  it('board ties on updated_at are ordered by id DESC (asc when asked)', async () => {
    const at = vn('2026-06-12 15:00');
    await ds.query('UPDATE tickets SET updated_at = $1 WHERE id IN ($2, $3, $4)', [at, ids.T4, ids.T5, ids.T6]);
    const r = await get(`from=${FROM}&to=${TO}&pageSize=50`);
    const tied = r.items.filter((t: TicketDto) => ['T4', 'T5', 'T6'].includes(t.code.replace('BT-', ''))).map((t: TicketDto) => t.id);
    expect(tied).toEqual([ids.T6, ids.T5, ids.T4]); // creation order T4 < T5 < T6 => ids ascend, so DESC
    const asc = await get(`from=${FROM}&to=${TO}&pageSize=50&sort=updatedAt&order=asc`);
    expect(asc.items.filter((t: TicketDto) => tied.includes(t.id)).map((t: TicketDto) => t.id)).toEqual([ids.T4, ids.T5, ids.T6]);
    const p2 = await get(`from=${FROM}&to=${TO}&pageSize=2&page=2`);
    expect(p2.items).toHaveLength(2);
    expect(p2.total).toBe(5);
  });

  it('a range is checked: both bounds, order, validity; an ISO instant works like the VN date', async () => {
    await http.get('/api/v1/tickets?from=2026-06-09').set(bearer(o.token)).expect(400);
    await http.get('/api/v1/tickets?from=2026-06-15&to=2026-06-09').set(bearer(o.token)).expect(400);
    await http.get('/api/v1/tickets?from=2026-02-30&to=2026-03-02').set(bearer(o.token)).expect(400);
    await http.get('/api/v1/tickets?from=2026-02-30T00:00:00Z&to=2026-03-05').set(bearer(o.token)).expect(400); // would roll over to 02/03
    await http.get('/api/v1/tickets?from=2026-06-09&to=2026-06-31T00:00:00Z').set(bearer(o.token)).expect(400);
    await http.get('/api/v1/tickets?from=1999-12-01&to=1999-12-05').set(bearer(o.token)).expect(400); // before 2000
    await http.get('/api/v1/tickets?from=1970-01-01T00:00:00Z&to=2026-06-09').set(bearer(o.token)).expect(400);
    await http.get('/api/v1/tickets?from=abc&to=2026-06-09').set(bearer(o.token)).expect(400);
    await http.get('/api/v1/tickets?from=2020-01-01&to=2026-06-09').set(bearer(o.token)).expect(400); // > 366 days
    const iso = await get(`from=${encodeURIComponent(EDGE_FROM.toISOString())}&to=${encodeURIComponent(EDGE_TO.toISOString())}`);
    expect(iso.summary).toMatchObject({ open: 6, completed: 2 });
    // `to` = 16:59:59Z is exclusive: the T8 completion at exactly that instant drops out
    const early = await get(`from=${FROM}&to=${encodeURIComponent('2026-06-14T16:59:59Z')}`);
    expect(early.summary.completed).toBe(1);
  });

  it('without a range the board lists every ticket and the KPIs use the 7 VN days ending today (and equal the live counts)', async () => {
    const r = await get('pageSize=50');
    expect(r.total).toBe(11);
    expect(r.summary.range.from).toBe(vn('2026-06-10 00:00').toISOString());
    expect(r.summary.range.to).toBe(vn('2026-06-17 00:00').toISOString());
    // live: open T1 T2 T4 T5 T6 T7 T11 (7); in progress T2 T5 T7; overdue (due < 16/06) T2 T4 T5 T6 T11; completed in 10–16/06: T3 T8 T9
    expect(r.summary).toMatchObject({ open: 7, inProgress: 3, overdue: 5, completed: 3 });
    expect(r.summary.byStatus).toEqual({ moi_tao: 4, dang_xu_ly: 3, cho_khach_xac_nhan: 0, hoan_thanh: 4 });
  });

  it('a TICKET past its due day only becomes overdue the day after (due == today is not overdue)', async () => {
    NOW = vn('2026-06-14 12:00');
    try {
      const a = await get('pageSize=50');
      const t5 = a.items.find((t: TicketDto) => t.code === 'BT-T5');
      expect(t5.dueDate).toBe('2026-06-14');
      expect(t5.overdue).toBe(false);
      NOW = vn('2026-06-15 00:00');
      const b = await get('pageSize=50');
      expect(b.items.find((t: TicketDto) => t.code === 'BT-T5').overdue).toBe(true);
    } finally { NOW = vn('2026-06-16 12:45'); }
  });

  it('q matches code, title, site name, assignee name and issue (LIKE-escaped)', async () => {
    const q = async (s: string) => keys((await get(`q=${encodeURIComponent(s)}&pageSize=50`)).items).sort();
    expect(await q('BT-T4')).toEqual(['T4']);
    expect(await q('quạt tản')).toEqual(['T4']); // title
    expect(await q('ồn bất thường')).toEqual(['T4']); // issue
    expect(await q('Kỹ Thuật')).toEqual(['T2', 'T5', 'T7']); // assignee full name
    expect((await q('Hòa Phát')).length).toBe(11); // site name
    expect(await q('%')).toEqual([]);
    expect(await q('nothing-matches')).toEqual([]);
  });

  it('q never returns another org\'s tickets', async () => {
    const other = await mkOrg();
    await build(other, { key: 'ZQ1', created: vn('2026-06-10 09:00'), status: 'moi_tao', title: 'Trùng khóa tìm kiếm ZQKEY', assignee: undefined });
    expect(keys((await get('q=ZQKEY&pageSize=50', other.token)).items)).toEqual(['ZQ1']);
    expect((await get('q=ZQKEY&pageSize=50')).items).toEqual([]);
    expect((await get('q=BT-ZQ1&pageSize=50')).total).toBe(0);
  });

  it('TicketDto carries the customer contact: name, salutation, role title, phone, email; attachmentCount is 0 without files', async () => {
    const r = await get('q=BT-T4');
    expect(r.items[0].customer).toMatchObject({ contactName: 'Trần Quốc Bảo', contactSalutation: 'Anh', contactTitle: 'Giám đốc kỹ thuật', phone: '0912 345 678', email: 'bao.tran@dtsolar.com.vn' });
    expect(r.items[0].attachmentCount).toBe(0);
    const d = (await http.get(`/api/v1/tickets/${ids.T4}`).set(bearer(o.token)).expect(200)).body;
    expect(d.customer.email).toBe('bao.tran@dtsolar.com.vn');
    expect(d.attachmentCount).toBe(0);
  });

  it('notes are capped at 500 characters (create and update); 500 is fine', async () => {
    const ok = 'a'.repeat(500);
    const bad = 'a'.repeat(501);
    await http.post('/api/v1/tickets').set(bearer(o.token)).send({ siteId: o.site, title: 'Ghi chú dài', notes: bad }).expect(400);
    const t = (await http.post('/api/v1/tickets').set(bearer(o.token)).send({ siteId: o.site, title: 'Ghi chú vừa', notes: ok }).expect(201)).body as TicketDto;
    await http.patch(`/api/v1/tickets/${t.id}`).set(bearer(o.token)).send({ notes: bad }).expect(400);
    expect((await http.patch(`/api/v1/tickets/${t.id}`).set(bearer(o.token)).send({ notes: ok }).expect(200)).body.notes).toBe(ok);
  });

  it('events written by the API carry the org clock, so a ticket created and completed now is in the KPIs of today', async () => {
    const t = (await http.post('/api/v1/tickets').set(bearer(o.token)).send({ siteId: o.site, title: 'Qua API', assigneeId: tech.id }).expect(201)).body as TicketDto;
    expect(t.createdAt).toBe(NOW.toISOString());
    const [e] = await ds.query('SELECT created_at c FROM ticket_events WHERE ticket_id = $1 AND type = $2', [t.id, 'created']);
    expect(new Date(e.c).toISOString()).toBe(NOW.toISOString());
    for (const s of ['dang_xu_ly', 'cho_khach_xac_nhan', 'hoan_thanh']) await http.post(`/api/v1/tickets/${t.id}/status`).set(bearer(o.token)).send({ status: s }).expect(200);
    const r = await get('pageSize=50');
    expect(r.summary.completed).toBe(4); // T3 T8 T9 + this one
    expect(r.summary.open).toBe(8); // the 7 live ones + "Ghi chú vừa" created above
  });

  it('ticket files: counted in list and detail, hidden from a technician on unassigned tickets, other orgs get 404', async () => {
    const up = (token: string, ticketId: string) => http.post('/api/v1/files').set(bearer(token)).field('module', 'tickets').field('entityType', 'ticket').field('entityId', ticketId)
      .attach('file', Buffer.from('anh hien truong'), { filename: 'hien-truong.jpg', contentType: 'image/jpeg' });
    const mine = ids.T5; // assigned to tech
    const notMine = ids.T4; // unassigned
    const f1 = (await up(o.token, mine).expect(201)).body.id as string;
    const f2 = (await up(o.token, notMine).expect(201)).body.id as string;
    await up(o.token, notMine).expect(201);
    // technician: own ticket ok, unassigned ticket 404 on upload / list / download / delete
    await up(tech.token, mine).expect(201);
    await up(tech.token, notMine).expect(404);
    expect((await http.get(`/api/v1/files?entityType=ticket&entityId=${mine}`).set(bearer(tech.token)).expect(200)).body.total).toBe(2);
    await http.get(`/api/v1/files?entityType=ticket&entityId=${notMine}`).set(bearer(tech.token)).expect(404);
    await http.get(`/api/v1/files/${f2}/download`).set(bearer(tech.token)).expect(404);
    await http.delete(`/api/v1/files/${f2}`).set(bearer(tech.token)).expect(404);
    await http.get(`/api/v1/files/${f1}/download`).set(bearer(tech.token)).expect(200);
    // owner / manager see everything of the org
    expect((await http.get(`/api/v1/files?entityType=ticket&entityId=${notMine}`).set(bearer(o.token)).expect(200)).body.total).toBe(2);
    // another org: 404 on the ticket's files and on the file itself
    const other = await mkOrg();
    await http.get(`/api/v1/files?entityType=ticket&entityId=${mine}`).set(bearer(other.token)).expect(404);
    await http.get(`/api/v1/files/${f1}/download`).set(bearer(other.token)).expect(404);
    await up(other.token, mine).expect(404);
    // attachmentCount in list and detail
    const list = await get('pageSize=50');
    const count = (k: string) => list.items.find((t: TicketDto) => t.code === `BT-${k}`).attachmentCount;
    expect(count('T5')).toBe(2);
    expect(count('T4')).toBe(2);
    expect(count('T1')).toBe(0);
    expect((await http.get(`/api/v1/tickets/${notMine}`).set(bearer(o.token)).expect(200)).body.attachmentCount).toBe(2);
    // another technician's ticket: download AND delete are 404 for a technician who is not the assignee
    const tech2 = await mkUser(o, RoleCode.TECHNICIAN, 'Phạm Kỹ Thuật Hai');
    const t2 = (await http.post('/api/v1/tickets').set(bearer(o.token)).send({ siteId: o.site, title: 'Của KTV hai', assigneeId: tech2.id }).expect(201)).body as TicketDto;
    const f3 = (await up(o.token, t2.id).expect(201)).body.id as string;
    await http.get(`/api/v1/files/${f3}/download`).set(bearer(tech.token)).expect(404);
    await http.delete(`/api/v1/files/${f3}`).set(bearer(tech.token)).expect(404);
    await http.get(`/api/v1/files/${f3}/download`).set(bearer(tech2.token)).expect(200);
    // a soft-deleted ticket: the technician is refused (404, like the list); a manager still passes (orphan cleanup)
    const manager = await mkUser(o, RoleCode.MANAGER, 'Quản lý');
    await ds.query('UPDATE tickets SET deleted_at = NOW() WHERE id = $1', [mine]);
    await http.get(`/api/v1/files/${f1}/download`).set(bearer(tech.token)).expect(404);
    await http.delete(`/api/v1/files/${f1}`).set(bearer(tech.token)).expect(404);
    await http.get(`/api/v1/files/${f1}/download`).set(bearer(manager.token)).expect(200);
    await ds.query('UPDATE tickets SET deleted_at = NULL WHERE id = $1', [mine]);
  });
});

describe('fixture case: tickets due the day before the previous window\'s end are overdue in it', () => {
  it('due 13/01, previous window ends 14/01 00:00 VN => overdue there (and now)', async () => {
    const o = await mkOrg();
    NOW = vn('2026-01-20 12:45');
    try {
      for (const k of ['A', 'B', 'C']) await build(o, { key: k, created: vn('2026-01-05 09:00'), status: 'moi_tao', due: '2026-01-13' });
      await build(o, { key: 'D', created: vn('2026-01-05 09:00'), status: 'moi_tao', due: '2026-01-14' }); // due == today of T: not overdue
      const r = (await http.get('/api/v1/tickets?from=2026-01-14&to=2026-01-21').set(bearer(o.token)).expect(200)).body;
      expect(r.summary.previous).toMatchObject({ open: 4, overdue: 3 }); // previous window [07/01, 14/01): T = 14/01 00:00 VN
      expect(r.summary).toMatchObject({ open: 4, overdue: 4 }); // current: T = now (20/01 12:45): D is overdue too
    } finally { NOW = vn('2026-06-16 12:45'); }
  });
});
