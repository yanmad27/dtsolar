import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module';
import { setupApp } from '../src/app.setup';
import { loadEnv } from '../src/config/env';
import { NOTIFICATIONS_LIMIT } from '@dt/shared';
import { buildTickets } from '../src/database/seeds/dtsolar-tickets';
import { runSeed } from '../src/database/seeds/seed';
import { bearer, loginToken } from './helpers';

loadEnv();
let app: INestApplication;
let ds: DataSource;
let http: ReturnType<typeof request>;
let org: string;
let admin: string;
const DEMO_NOW = new Date('2025-01-20T05:45:00.000Z');
const W7 = 'from=2025-01-14&to=2025-01-21';
const rows = async (sql: string, p: unknown[] = []) => (await ds.query(sql, [org, ...p])) as Record<string, string>[];

/**
 * The seed owns exactly these tickets (natural key: code). A DB that already holds demo or journey work also holds tickets,
 * analyses and alerts the seed does not own and never deletes; every assertion below is therefore about fixture rows only, or about
 * fixture rows + a non-fixture contribution measured separately (KPIs are organization-wide by design). Nothing is deleted here
 * except rows a test inserted itself.
 */
const FX_CODES = buildTickets().map((t) => t.code);
const FX_SEQ_MAX = Math.max(...FX_CODES.filter((c) => c.startsWith('BT-250120-')).map((c) => Number(c.slice(11))));
const isFx = (t: { code: string }) => FX_CODES.includes(t.code);
/** Every ticket of a list query across pages (pageSize 100). */
async function allTickets(qs: string) {
  const out: { id: string; code: string; status: string; overdue: boolean }[] = [];
  for (let page = 1; ; page++) {
    const r = await get(`/tickets?${qs}&page=${page}&pageSize=100`);
    out.push(...r.items);
    if (r.items.length < 100) return out;
  }
}
/** KPI contribution of NON-fixture tickets for one window, same definitions as TicketsService.kpis (snapshot at min(to, demo_now)). */
async function nonFixtureKpi(from: string, to: string) {
  const at = new Date(Math.min(new Date(to).getTime(), DEMO_NOW.getTime()));
  const day = new Date(at.getTime() + 7 * 3_600_000).toISOString().slice(0, 10);
  const [snap] = (await ds.query(
    `SELECT COALESCE(SUM((s.st IN ('moi_tao','dang_xu_ly','cho_khach_xac_nhan'))::int), 0) AS open, COALESCE(SUM((s.st = 'dang_xu_ly')::int), 0) AS in_progress,
            COALESCE(SUM((s.st IN ('moi_tao','dang_xu_ly','cho_khach_xac_nhan') AND s.due_date < $1)::int), 0) AS overdue
       FROM (SELECT t.due_date, COALESCE((SELECT e.to_status FROM ticket_events e WHERE e.organization_id = t.organization_id AND e.ticket_id = t.id AND e.to_status IS NOT NULL AND e.created_at <= $2 ORDER BY e.created_at DESC, e.id DESC LIMIT 1), CASE WHEN t.created_at <= $3 THEN 'moi_tao' END) AS st
               FROM tickets t WHERE t.organization_id = $4 AND t.deleted_at IS NULL AND NOT (t.code = ANY($5::text[]))) s`,
    [day, at, at, org, FX_CODES],
  )) as Record<string, string>[];
  const [{ n }] = (await ds.query("SELECT COUNT(*) n FROM tickets WHERE organization_id = $1 AND deleted_at IS NULL AND status = 'hoan_thanh' AND completed_at >= $2 AND completed_at < $3 AND NOT (code = ANY($4::text[]))", [org, new Date(from), new Date(to), FX_CODES])) as Record<string, string>[];
  return { open: Number(snap.open), inProgress: Number(snap.in_progress), overdue: Number(snap.overdue), completed: Number(n) };
}
/** Asserts the KPI cards equal the fixture figures plus whatever non-fixture tickets add (zero on a fresh seed). */
async function expectKpis(qs: string, fx: { open: number; inProgress: number; overdue: number; completed: number }, prev?: { open: number; inProgress: number; overdue: number; completed: number }) {
  const r = await get(`/tickets?${qs}&pageSize=1`);
  const { from, to, previousFrom } = r.summary.range as { from: string; to: string; previousFrom: string };
  const add = (a: typeof fx, b: typeof fx) => ({ open: a.open + b.open, inProgress: a.inProgress + b.inProgress, overdue: a.overdue + b.overdue, completed: a.completed + b.completed });
  expect(r.summary).toMatchObject(add(fx, await nonFixtureKpi(from, to)));
  if (prev) expect(r.summary.previous).toMatchObject(add(prev, await nonFixtureKpi(previousFrom, from)));
  return r;
}
/** Every alert of the org across pages; fixture ones carry a fixtureKey. */
async function allAlerts() {
  const out: Record<string, unknown>[] = [];
  for (let page = 1; ; page++) {
    const r = await get(`/alerts?page=${page}&pageSize=100`);
    out.push(...r.items);
    if (r.items.length < 100) return out;
  }
}
/** The bell the service must return, derived from the DB alone: open alerts of active sites, newest first (detected_at, id), capped at NOTIFICATIONS_LIMIT, with the user's seen flag. */
async function expectedBell(email: string) {
  const list = (await ds.query(
    `SELECT a.id, (x.id IS NOT NULL) AS seen FROM alerts a JOIN sites s ON s.id = a.site_id AND s.organization_id = a.organization_id AND s.deleted_at IS NULL
       LEFT JOIN alert_seen_states x ON x.organization_id = a.organization_id AND x.alert_id = a.id AND x.user_id = (SELECT id FROM users WHERE organization_id = a.organization_id AND email = $1)
      WHERE a.organization_id = $2 AND a.status = 'mo' AND a.deleted_at IS NULL ORDER BY a.detected_at DESC, a.id DESC LIMIT $3`,
    [email, org, NOTIFICATIONS_LIMIT],
  )) as { id: string; seen: boolean }[];
  return list.map((r) => ({ id: String(r.id), seen: r.seen === true }));
}
/** Open alerts the user has not seen that the seed does NOT own (zero on a fresh seed): they add to the bell by design. */
async function nonFixtureUnseen(email: string) {
  const [{ n }] = await rows("SELECT COUNT(*) n FROM alerts a JOIN sites s ON s.id = a.site_id AND s.organization_id = a.organization_id AND s.deleted_at IS NULL WHERE a.organization_id = $1 AND a.status = 'mo' AND a.deleted_at IS NULL AND a.fixture_key IS NULL AND NOT EXISTS (SELECT 1 FROM alert_seen_states x WHERE x.alert_id = a.id AND x.user_id = (SELECT id FROM users WHERE organization_id = a.organization_id AND email = $2))", [email]);
  return Number(n);
}
/** The fixture analysis (version 1) fetched by id: the history list is paged newest first, so v1 may be beyond page 1 once developer versions pile up. */
const v1Of = async (alertId: string) => get(`/alerts/${alertId}/analyses/${(await rows('SELECT id FROM alert_analyses WHERE organization_id = $1 AND alert_id = $2 AND version = 1', [alertId]))[0].id}`);
const get = async (url: string, token = admin) => (await http.get(`/api/v1${url}`).set(bearer(token)).expect(200)).body;

/** Row checksums of everything F4d owns (updated_at included, so any touched row changes it) + the other org's rows. */
async function snapshot() {
  const t = async (table: string, cols: string, where = 'organization_id = $1') => {
    const [r] = (await ds.query(`SELECT COUNT(*) n, COALESCE(SUM(hashtextextended(CONCAT_WS('|', ${cols}), 0)::numeric), 0)::text crc FROM "${table}" WHERE ${where}`, where.includes('$1') ? [org] : [])) as Record<string, string>[];
    return r;
  };
  return {
    alerts: await t('alerts', 'id, fixture_key, site_id, device_id, type, severity, status, detail, detected_at, seen_at, created_at, updated_at, deleted_at'),
    analyses: await t('alert_analyses', 'id, alert_id, version, cause_code, cause, confidence, evidence, explanation, recommendations, input_hash, created_at, updated_at'),
    seen: await t('alert_seen_states', 'id, user_id, alert_id, seen_at, created_at'),
    tickets: await t('tickets', 'id, code, site_id, alert_id, open_alert_id, status, priority, assignee_id, due_date, notes, checklist, completed_at, created_at, updated_at, deleted_at'),
    events: await t('ticket_events', 'id, ticket_id, type, from_status, to_status, assignee_id, created_at, updated_at'),
    files: await t('files', 'id, entity_id, original_name, stored_name, file_size, created_at, updated_at'),
    sequences: await t('ticket_sequences', 'day, last_value'),
    // Only the 6 technicians of this seed: the runner's own loop re-saves the 4 base users (touching their updated_at) on every run.
    users: await t('users', 'id, email, role_id, full_name, password_hash, created_at, updated_at', "organization_id = $1 AND email IN ('hung.nguyen@dtsolar.vn', 'duy.pham@dtsolar.vn', 'hai.vo@dtsolar.vn', 'tam.tran@dtsolar.vn', 'nam.do@dtsolar.vn', 'phuc.le@dtsolar.vn')"),
    orgs: await t('organizations', 'id, demo_now, last_detection_at', '1 = 1'),
    otherAlerts: await t('alerts', 'id, updated_at', 'organization_id <> $1'),
    otherTickets: await t('tickets', 'id, updated_at', 'organization_id <> $1'),
  };
}

beforeAll(async () => {
  process.env.AUTH_THROTTLE_LIMIT = '1000';
  const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
  app = mod.createNestApplication();
  setupApp(app);
  await app.init();
  await app.listen(0, '127.0.0.1'); // #112: loopback-only, see test/env.ts
  ds = app.get(DataSource);
  await runSeed(ds);
  http = request(app.getHttpServer());
  org = (await ds.query("SELECT id FROM organizations WHERE code = 'DTSOLAR'"))[0].id;
  admin = await loginToken(app, 'DTSOLAR', 'admin@dtsolar.vn');
});
afterAll(async () => { await app.close(); });

describe('F4d seed: authored alerts, analyses and bell', () => {
  it('GET /alerts lists the 12 authored rows newest first, with the 02 "type (detail)" cells', async () => {
    const everything = await allAlerts();
    const items = everything.filter((a) => a.fixtureKey) as Record<string, any>[]; // eslint-disable-line @typescript-eslint/no-explicit-any
    const others = everything.filter((a) => !a.fixtureKey);
    const r = { items, summary: (await get('/alerts?pageSize=1')).summary, lastDetectionAt: (await get('/alerts?pageSize=1')).lastDetectionAt };
    expect(items).toHaveLength(12);
    const head = await get('/alerts?pageSize=1');
    expect(head.total).toBe(12 + others.length); // fixtures + whatever else the list shows
    expect(head.summary.total).toBe(12 + others.length);
    expect(items.map((a) => a.detectedAt)).toEqual([...items.map((a) => a.detectedAt)].sort().reverse());
    const row = (a: Record<string, unknown>) => [a.siteName, a.deviceCode, a.type, a.severity, a.status, a.detectedAt, a.detail, a.seenAt];
    expect(r.items.slice(0, 4).map(row)).toEqual([
      ['NM ĐMT Long An 1', 'INV-02', 'output_drop', 'cao', 'mo', '2025-01-20T02:24:00.000Z', { type: 'output_drop', dropPercent: 18.7, baselineDays: 7 }, null],
      ['Kho lạnh Bình Dương', 'INV-03', 'inverter_offline', 'trung_binh', 'mo', '2025-01-20T01:57:00.000Z', { type: 'inverter_offline', deviceCode: 'INV-03', durationMinutes: 15, exceeds: true }, null],
      ['Nhà máy Cần Thơ', 'INV-01', 'high_temperature', 'trung_binh', 'mo', '2025-01-19T09:12:00.000Z', { type: 'high_temperature', deviceCode: 'INV-01', temperatureC: 78, thresholdC: 75 }, null],
      ['Trang trại Tây Ninh', null, 'scheduled_maintenance', 'thap', 'mo', '2025-01-19T03:05:00.000Z', { type: 'scheduled_maintenance', dueInDays: 3 }, '2025-01-20T01:00:00.000Z'],
    ]);
    const key = (n: number) => r.items.find((a) => a.fixtureKey === (n === 1 ? 'alert-la1-output-drop' : `alert-fx-${String(n).padStart(2, '0')}`))!;
    expect([5, 6, 7, 8, 9, 10, 11, 12].map((n) => [key(n).severity, key(n).status, key(n).deviceCode, key(n).detectedAt])).toEqual([
      ['trung_binh', 'mo', 'INV-02', '2025-01-18T07:26:00.000Z'], ['thap', 'da_xu_ly', 'INV-01', '2025-01-18T02:18:00.000Z'], ['thap', 'mo', 'INV-07', '2025-01-17T08:40:00.000Z'],
      ['thap', 'da_xu_ly', 'INV-02', '2025-01-16T04:07:00.000Z'], ['cao', 'mo', 'INV-02', '2025-01-16T02:10:00.000Z'], ['trung_binh', 'da_xu_ly', 'INV-02', '2025-01-15T06:20:00.000Z'],
      ['thap', 'da_xu_ly', 'INV-01', '2025-01-15T00:55:00.000Z'], ['thap', 'da_xu_ly', 'INV-01', '2025-01-14T09:30:00.000Z'],
    ]);
    // Summary is org-wide: fixture figures + the open non-fixture alerts listed alongside (none on a fresh seed).
    const extra = { cao: 0, trung_binh: 0, thap: 0 } as Record<string, number>;
    for (const a of others) if (a.status === 'mo') extra[a.severity as string]++;
    expect(r.summary).toMatchObject({ open: 7 + extra.cao + extra.trung_binh + extra.thap, bySeverity: { cao: 2 + extra.cao, trung_binh: 3 + extra.trung_binh, thap: 2 + extra.thap } });
    expect(r.lastDetectionAt).toBe('2025-01-20T03:30:00.000Z');
  });

  it('every alert opens with a non-empty fixture-v1 analysis; alert-la1-output-drop matches spec 6.1', async () => {
    const list = (await allAlerts()).filter((x) => x.fixtureKey) as { id: string; fixtureKey: string; latestAnalysisId: string | null }[]; // the seed's twelve
    expect(list.every((a) => a.latestAnalysisId)).toBe(true);
    for (const a of list) {
      const first = (await v1Of(a.id)) as { analyzerVersion: string; cause: string; explanation: string; evidenceSummary: string; recommendations: unknown[] };
      expect(first.analyzerVersion).toBe('fixture-v1');
      expect([first.cause, first.explanation, first.evidenceSummary].every((x) => x.length > 0) && first.recommendations.length >= 2).toBe(true);
    }
    const la1 = list.find((a) => a.fixtureKey === 'alert-la1-output-drop')!;
    const a1 = await v1Of(la1.id);
    expect(a1).toMatchObject({
      version: 1, causeCode: 'soiling', confidence: 0.86, confidencePct: 86, analyzerVersion: 'fixture-v1',
      cause: 'Hiệu suất nhóm tấm pin nối với INV-02 giảm do bụi bẩn bám trên bề mặt tấm pin.',
      evidenceSummary: expect.stringContaining('INV-02 có sản lượng thấp hơn ~22%'),
      explanation: expect.stringContaining('Sản lượng toàn công trình giảm 18,7%'),
      window: { date: '2025-01-20', start: '2025-01-19T02:24:00.000Z', end: '2025-01-20T02:24:00.000Z' },
    });
    expect(a1.recommendations.map((r: { step: number }) => r.step)).toEqual([1, 2, 3]);
    expect(a1.evidence.map((e: { key: string }) => e.key)).toEqual(['peer_energy', 'irradiation', 'inverter_temperature']);
  });

  it('the bell shows exactly 3 unseen open fixture alerts (#1-#3) to every DTSOLAR user', async () => {
    const r = await get('/notifications');
    // The bell list is capped and newest first, so non-fixture alerts can fill it: read the fixture unseen set from the DB instead.
    const unseenFx = await rows("SELECT a.detected_at d FROM alerts a WHERE a.organization_id = $1 AND a.fixture_key IS NOT NULL AND a.status = 'mo' AND a.deleted_at IS NULL AND NOT EXISTS (SELECT 1 FROM alert_seen_states x WHERE x.alert_id = a.id AND x.user_id = (SELECT id FROM users WHERE organization_id = a.organization_id AND email = 'admin@dtsolar.vn')) ORDER BY a.detected_at DESC");
    expect(unseenFx.map((x) => new Date(x.d).toISOString())).toEqual(['2025-01-20T02:24:00.000Z', '2025-01-20T01:57:00.000Z', '2025-01-19T09:12:00.000Z']);
    expect(r.items.map((i: { id: string; seen: boolean }) => ({ id: i.id, seen: i.seen }))).toEqual(await expectedBell('admin@dtsolar.vn')); // ids, order and seen flags
    expect(r.unseenCount).toBe(3 + (await nonFixtureUnseen('admin@dtsolar.vn'))); // non-fixture open alerts legitimately add to the bell
    const mgr = await loginToken(app, 'DTSOLAR', 'manager@dtsolar.vn');
    const m = await get('/notifications', mgr);
    expect(m.items.map((i: { id: string; seen: boolean }) => ({ id: i.id, seen: i.seen }))).toEqual(await expectedBell('manager@dtsolar.vn'));
    expect(m.unseenCount).toBe(3 + (await nonFixtureUnseen('manager@dtsolar.vn')));
  });
});

describe('F4d seed: technicians and tickets', () => {
  it('provisions the 6 technicians of design 05 (plus the existing, unassigned one)', async () => {
    const t = (await get('/technicians')) as { fullName: string; email: string; openTickets: number }[];
    const names = ['Nguyễn Văn Hưng', 'Phạm Quốc Duy', 'Võ Đức Hải', 'Trần Minh Tâm', 'Đỗ Thành Nam', 'Lê Hoàng Phúc'];
    expect(names.every((n) => t.some((x) => x.fullName === n))).toBe(true);
    expect(t.find((x) => x.email === 'duy.pham@dtsolar.vn')).toBeDefined();
    expect(t).toHaveLength(7);
    expect(t.find((x) => x.email === 'tech@dtsolar.vn')?.openTickets).toBe(0);
    expect(await loginToken(app, 'DTSOLAR', 'hai.vo@dtsolar.vn')).toBeTruthy();
  });

  it('KPI cards of the W7 window: 24 / 12 / 4 / 38, previous 21 / 11 / 6 / 32, board 6 / 12 / 4 / 38', async () => {
    // Fixture-scoped: the board of the window lists 60 fixture tickets (6 / 12 / 4 / 38), whatever else the org holds.
    const board = (await allTickets(W7)).filter(isFx);
    expect(board).toHaveLength(60);
    const byStatus: Record<string, number> = { moi_tao: 0, dang_xu_ly: 0, cho_khach_xac_nhan: 0, hoan_thanh: 0 };
    for (const t of board) byStatus[t.status]++;
    expect(byStatus).toEqual({ moi_tao: 6, dang_xu_ly: 12, cho_khach_xac_nhan: 4, hoan_thanh: 38 });
    // The API summary / total are org-wide for the window: fixture counts + the non-fixture tickets of the same board.
    const whole = await allTickets(W7);
    const extraBy: Record<string, number> = { moi_tao: 0, dang_xu_ly: 0, cho_khach_xac_nhan: 0, hoan_thanh: 0 };
    for (const t of whole.filter((t) => !isFx(t))) extraBy[t.status]++;
    const head = await get(`/tickets?${W7}&pageSize=1`);
    expect(head.total).toBe(60 + whole.length - board.length);
    expect(head.summary.byStatus).toEqual({ moi_tao: 6 + extraBy.moi_tao, dang_xu_ly: 12 + extraBy.dang_xu_ly, cho_khach_xac_nhan: 4 + extraBy.cho_khach_xac_nhan, hoan_thanh: 38 + extraBy.hoan_thanh });
    // The cards are organization-wide: fixture figures + the (measured) non-fixture contribution.
    await expectKpis(W7, { open: 24, inProgress: 12, overdue: 4, completed: 38 }, { open: 21, inProgress: 11, overdue: 6, completed: 32 });
    expect(await rows(`SELECT COUNT(*) n FROM tickets WHERE organization_id = $1 AND code = ANY($2::text[])`, [FX_CODES])).toEqual([{ n: '94' }]);
    // The default window (no from/to) is the same 7 VN days ending today (demo clock).
    await expectKpis('', { open: 24, inProgress: 12, overdue: 4, completed: 38 });
  });

  it('the 12 visible cards are the first three of their column (updated_at desc, id desc)', async () => {
    const expected: Record<string, string[]> = {
      moi_tao: ['BT-250120-0078', 'BT-250120-0076', 'BT-250119-0075'],
      dang_xu_ly: ['BT-250116-0043', 'BT-250118-0067', 'BT-250118-0065'],
      cho_khach_xac_nhan: ['BT-250115-0038', 'BT-250114-0032', 'BT-250114-0031'],
      hoan_thanh: ['BT-250113-0027', 'BT-250113-0026', 'BT-250112-0022'],
    };
    for (const [status, codes] of Object.entries(expected)) {
      const fx = (await allTickets(`${W7}&status=${status}`)).filter(isFx); // list order is preserved; non-fixture cards are skipped
      expect(fx.slice(0, 3).map((t) => t.code)).toEqual(codes);
    }
    const fxItem = async (status: string, i: number) => (await allTickets(`${W7}&status=${status}`)).filter(isFx)[i];
    const c = await fxItem('moi_tao', 0);
    expect(c).toMatchObject({ priority: 'cao', siteName: 'NM ĐMT Long An 1', title: 'Cảnh báo giảm sản lượng bất thường (string 3)', assignee: { fullName: 'Nguyễn Văn Hưng' }, dueDate: '2025-01-22' });
    const done = await fxItem('hoan_thanh', 2);
    expect(done).toMatchObject({ priority: 'thap', siteName: 'Trạm mái Cần Thơ', dueDate: '2025-01-13', completedAt: '2025-01-14T02:40:00.000Z' });
  });

  it('BT-250116-0043 drawer: stepper times, due today, customer, checklist 3/5, note, 2 attachments, linked alert', async () => {
    const list = (await allTickets(`${W7}&status=dang_xu_ly`)).filter(isFx);
    const d = await get(`/tickets/${list.find((t) => t.code === 'BT-250116-0043')!.id}`);
    expect(d).toMatchObject({
      code: 'BT-250116-0043', priority: 'cao', status: 'dang_xu_ly', siteName: 'NM ĐMT Long An 1', issue: 'Inverter INV-02 ngừng hoạt động (mất kết nối)', dueDate: '2025-01-20', overdue: false,
      assignee: { fullName: 'Phạm Quốc Duy' }, attachmentCount: 2, notes: 'Đã kiểm tra log: lỗi mất truyền thông. Đang thay cáp mạng và kiểm tra lại kết nối với SCADA.',
      customer: { name: 'Công ty CP DT Solar Long An', contactName: 'Trần Quốc Bảo', contactSalutation: 'Anh', phone: '0912 345 678', email: 'bao.tran@dtsolar.com.vn' },
      alert: { severity: 'cao', status: 'mo' },
    });
    expect(d.notes).toHaveLength(92);
    expect(d.checklist.map((c: { done: boolean }) => c.done)).toEqual([true, true, true, false, false]);
    const step = (to: string) => d.events.find((e: { toStatus: string }) => e.toStatus === to)?.at;
    expect([step('moi_tao'), step('dang_xu_ly'), step('cho_khach_xac_nhan'), step('hoan_thanh')]).toEqual(['2025-01-16T02:24:00.000Z', '2025-01-16T03:15:00.000Z', undefined, undefined]);
    expect(d.events.map((e: { type: string }) => e.type)).toEqual(['created', 'assigned', 'status_changed']);
    const alert = (await get(`/alerts/${d.alertId}`)) as { fixtureKey: string; detail: { durationMinutes: number } };
    expect(alert).toMatchObject({ fixtureKey: 'alert-fx-09', detail: { durationMinutes: 45 } });
    const files = (await get(`/files?entityType=ticket&entityId=${d.id}`)).items as { id: string; originalName: string; mimeType: string }[];
    expect(files.map((f) => [f.originalName, f.mimeType]).sort()).toEqual([['BT-250116-0043-anh-hien-truong.jpg', 'image/jpeg'], ['BT-250116-0043-log-inverter-INV-02.txt', 'text/plain']]);
    for (const f of files) {
      const dl = await http.get(`/api/v1/files/${f.id}/download`).set(bearer(admin)).expect(200);
      expect(Number(dl.headers['content-length'] ?? '1')).toBeGreaterThan(0);
    }
  });

  it('the Chờ cards due 18/01 and 19/01 and the two old open tickets count as overdue; due == today is red but not overdue', async () => {
    const od = (await allTickets('')).filter((t) => isFx(t) && t.overdue).map((t) => t.code).sort();
    expect(od).toEqual(['BT-250108-0002', 'BT-250109-0003', 'BT-250114-0031', 'BT-250114-0032']);
  });

  it('ticket_sequences continue after the fixtures: the next live ticket is the next free number, never a fixture one', async () => {
    const seq = async () => Number((await rows("SELECT last_value AS v FROM ticket_sequences WHERE organization_id = $1 AND day = '250120'"))[0].v);
    const before = await seq();
    // Property that guards collisions: the counter is at least the highest fixture number (78) and the highest number any ticket of the day holds.
    expect(before).toBeGreaterThanOrEqual(FX_SEQ_MAX);
    expect(FX_SEQ_MAX).toBe(78);
    const [{ top }] = await rows("SELECT COALESCE(MAX(SUBSTRING(code, 11)::int), 0) top FROM tickets WHERE organization_id = $1 AND left(code, 10) = 'BT-250120-'");
    expect(before).toBeGreaterThanOrEqual(Number(top));
    const site = (await get('/sites?pageSize=1')).items[0].id;
    const t = (await http.post('/api/v1/tickets').set(bearer(admin)).send({ siteId: site, title: 'Phiếu thử nghiệm seed' }).expect(201)).body;
    expect(t.code).toBe(`BT-250120-${String(before + 1).padStart(4, '0')}`); // 0079 on a fresh seed
    expect(before + 1).toBeGreaterThan(FX_SEQ_MAX);
    expect(new Date(t.createdAt).getTime()).toBeLessThanOrEqual(DEMO_NOW.getTime());
    await ds.query('DELETE FROM ticket_events WHERE organization_id = $1 AND ticket_id = $2', [org, t.id]);
    await ds.query('DELETE FROM tickets WHERE organization_id = $1 AND id = $2', [org, t.id]);
    await ds.query("UPDATE ticket_sequences SET last_value = $1 WHERE organization_id = $2 AND day = '250120'", [before, org]); // restore exactly what was there
  });
});

describe('F4d seed: invariants', () => {
  it('nothing the seed owns is dated after demo_now', async () => {
    const q = async (sql: string, extra: unknown[] = []) => Number((await rows(sql, [...extra, DEMO_NOW]))[0].n);
    const fxTickets = '(SELECT id FROM tickets WHERE organization_id = $1 AND code = ANY($2::text[]))';
    expect(await q('SELECT COUNT(*) n FROM alerts WHERE organization_id = $1 AND deleted_at IS NULL AND fixture_key IS NOT NULL AND GREATEST(detected_at, last_detected_at, COALESCE(seen_at, to_timestamp(0)), created_at, updated_at) > $2')).toBe(0);
    expect(await q("SELECT COUNT(*) n FROM alert_analyses WHERE organization_id = $1 AND analyzer_version = 'fixture-v1' AND GREATEST(created_at, updated_at) > $2")).toBe(0);
    expect(await q('SELECT COUNT(*) n FROM alert_seen_states WHERE organization_id = $1 AND alert_id IN (SELECT id FROM alerts WHERE organization_id = $2 AND fixture_key IS NOT NULL) AND GREATEST(seen_at, created_at) > $3', [org])).toBe(0);
    expect(await q(`SELECT COUNT(*) n FROM tickets WHERE organization_id = $1 AND code = ANY($2::text[]) AND GREATEST(created_at, updated_at, COALESCE(completed_at, to_timestamp(0))) > $3`, [FX_CODES])).toBe(0);
    expect(await q(`SELECT COUNT(*) n FROM ticket_events WHERE organization_id = $1 AND ticket_id IN ${fxTickets} AND GREATEST(created_at, updated_at) > $3`, [FX_CODES])).toBe(0);
    expect(await q(`SELECT COUNT(*) n FROM files WHERE organization_id = $1 AND entity_type = 'ticket' AND entity_id IN ${fxTickets} AND GREATEST(created_at, updated_at) > $3`, [FX_CODES])).toBe(0);
    expect(await q("SELECT COUNT(*) n FROM users WHERE organization_id = $1 AND email IN ('hung.nguyen@dtsolar.vn', 'duy.pham@dtsolar.vn', 'hai.vo@dtsolar.vn', 'tam.tran@dtsolar.vn', 'nam.do@dtsolar.vn', 'phuc.le@dtsolar.vn') AND created_at > $2")).toBe(0);
  });

  it('a re-run is a no-op (row checksums, updated_at included, are unchanged) and leaves other orgs untouched', async () => {
    const before = await snapshot();
    await runSeed(ds);
    expect(await snapshot()).toEqual(before);
  });

  it('an old dev DB converges: a stale fixture alert/analysis and a wrong ticket are repaired in place', async () => {
    const [la1] = await rows("SELECT id FROM alerts WHERE organization_id = $1 AND fixture_key = 'alert-la1-output-drop'");
    const [an] = await rows('SELECT id FROM alert_analyses WHERE organization_id = $1 AND alert_id = $2 AND version = 1', [la1.id]);
    const [tk] = await rows("SELECT id FROM tickets WHERE organization_id = $1 AND code = 'BT-250116-0043'");
    await ds.query("UPDATE alerts SET severity = 'thap', detected_at = '2026-12-09 03:00:00', window_date = '2026-12-09', detail = NULL, status = 'da_xu_ly' WHERE id = $1", [la1.id]);
    await ds.query("UPDATE alert_analyses SET analyzer_version = 'rule-based-v1', cause_code = 'undetermined', cause = 'x' WHERE id = $1", [an.id]);
    await ds.query("UPDATE tickets SET status = 'moi_tao', priority = 'thap', open_alert_id = NULL WHERE id = $1", [tk.id]);
    await ds.query("DELETE FROM ticket_events WHERE ticket_id = $1 AND type = 'status_changed'", [tk.id]);
    const staleDay = new Date(Date.now() - Math.floor(Math.random() * 3000) * 86_400_000).toISOString().slice(0, 10); // soft-deleted rows keep their dedup key: a fresh day per run
    const unkeyedBefore = Number((await rows('SELECT COUNT(*) n FROM alerts WHERE organization_id = $1 AND fixture_key IS NULL AND deleted_at IS NULL'))[0].n);
    const ins = (await ds.query("INSERT INTO alerts (organization_id, site_id, device_id, type, severity, status, title, description, window_date, window_end, detected_at, last_detected_at, drop_pct, baseline_value, current_value, unit, threshold_pct, expected_slots, current_slots, baseline_days, sim_revision, simulated) SELECT organization_id, site_id, device_id, 'output_drop', 'cao', 'mo', 'Sản lượng giảm bất thường', 'd', $1, NOW(), NOW(), NOW(), 20, 1, 1, 'kWh', 15, 1, 1, 7, 0, true FROM alerts WHERE id = $2 RETURNING id", [staleDay, la1.id])) as { id: string }[];
    await runSeed(ds);
    const [fixed] = (await ds.query('SELECT severity, status, detected_at, detail FROM alerts WHERE id = $1', [la1.id])) as Record<string, string>[];
    expect(fixed).toMatchObject({ severity: 'cao', status: 'mo' });
    expect(new Date(fixed.detected_at).toISOString()).toBe('2025-01-20T02:24:00.000Z');
    expect((await ds.query('SELECT analyzer_version, cause_code FROM alert_analyses WHERE id = $1', [an.id]))[0]).toEqual({ analyzer_version: 'fixture-v1', cause_code: 'soiling' });
    expect((await ds.query('SELECT status, priority, open_alert_id IS NOT NULL AS linked FROM tickets WHERE id = $1', [tk.id]))[0]).toMatchObject({ status: 'dang_xu_ly', priority: 'cao' });
    expect(Number((await ds.query('SELECT open_alert_id IS NOT NULL AS linked FROM tickets WHERE id = $1', [tk.id]))[0].linked)).toBe(1);
    expect(await ds.query('SELECT type FROM ticket_events WHERE ticket_id = $1 ORDER BY id', [tk.id])).toEqual([{ type: 'created' }, { type: 'assigned' }, { type: 'status_changed' }]);
    expect((await get('/alerts?pageSize=1')).total).toBe(12 + unkeyedBefore + 1); // 12 fixtures + whatever unkeyed rows existed + this test's row: none is deleted by the seed
    await ds.query('DELETE FROM alerts WHERE organization_id = $1 AND id = $2', [org, ins[0].id]); // only the row this test inserted
    await expectKpis(W7, { open: 24, inProgress: 12, overdue: 4, completed: 38 });
  });
});

describe('F4d seed: reseed repairs fixture-owned state only', () => {
  it('a reseed undoes marking alert #1 seen but keeps its developer v2; an unkeyed detector-style alert (simulated, detector title) after demo_now survives', async () => {
    const la1 = (await allAlerts()).find((a) => a.fixtureKey === 'alert-la1-output-drop') as { id: string };
    // (the API refuses a re-run on a fixture alert with 409 once the sim revision differs; an old DB can still hold a v2 from the rule-based analyzer)
    const mine: string[] = []; // ids of the developer analyses THIS run inserted: the only rows asserted on and deleted (an older run's leftovers are never touched)
    const tag = `x-176-${process.pid}-${Date.now()}`;
    const dev = async (i: number) => { const r = (await ds.query("INSERT INTO alert_analyses (organization_id, alert_id, version, cause_code, cause, confidence, evidence, explanation, recommendations, \"window\", coverage, analyzer_version, input_hash, simulated) SELECT organization_id, alert_id, (SELECT MAX(version) + 1 FROM alert_analyses WHERE alert_id = $1), 'undetermined', 'dev', 0.5, evidence, 'dev', recommendations, \"window\", coverage, 'rules-v1', $2, true FROM alert_analyses WHERE alert_id = $3 AND version = 1 RETURNING id", [la1.id, `${tag}-${i}`, la1.id])) as { id: string }[]; mine.push(String(r[0].id)); return String(r[0].id); };
    let live: { id: string }[] | undefined;
    try {
      for (let i = 0; i < 25; i++) await dev(i); // > one page (20) of developer versions: v1 must not depend on page 1
      const vOwn = Number((await rows('SELECT version FROM alert_analyses WHERE organization_id = $1 AND id = $2', [mine[mine.length - 1]]))[0].version);
      await http.post(`/api/v1/alerts/${la1.id}/seen`).set(bearer(admin)).expect(200);
      const unseenNow = async (extra: number) => expect((await get('/notifications')).unseenCount).toBe(extra + (await nonFixtureUnseen('admin@dtsolar.vn'))); // fixtures + measured non-fixture part
      await unseenNow(2);
      const [{ site_id }] = await ds.query('SELECT site_id FROM alerts WHERE id = $1', [la1.id]);
      const day = new Date(Date.now() - (4000 + Math.floor(Math.random() * 3000)) * 86_400_000).toISOString().slice(0, 10);
      live = (await ds.query("INSERT INTO alerts (organization_id, site_id, device_id, type, severity, status, title, description, window_date, window_end, detected_at, last_detected_at, drop_pct, baseline_value, current_value, unit, threshold_pct, expected_slots, current_slots, baseline_days, sim_revision, simulated) VALUES ($1, $2, NULL, 'output_drop', 'cao', 'mo', 'Sản lượng giảm bất thường', 'live', $3, NOW(), NOW(), NOW(), 20, 1, 1, 'kWh', 15, 1, 1, 7, 0, true) RETURNING id", [org, site_id, day])) as { id: string }[];
      await runSeed(ds);
      expect(Number((await rows(`SELECT COUNT(*) n FROM alert_analyses WHERE organization_id = $1 AND alert_id = $2 AND id = ANY($3::bigint[])`, [la1.id, mine]))[0].n)).toBe(25);
      expect((await get(`/alerts/${la1.id}/analyses?pageSize=100`)).items.map((x: { version: number }) => x.version)).toContain(vOwn); // #176: the seed owns v1 only, the developer version survives
      expect(await v1Of(la1.id)).toMatchObject({ causeCode: 'soiling', confidence: 0.86, analyzerVersion: 'fixture-v1' });
      await unseenNow(3); // 3 fixtures unseen again after the reseed; the live alert is open and unseen, so the measured non-fixture part (+1) counts it
      expect(Number((await rows('SELECT COUNT(*) n FROM alerts WHERE organization_id = $1 AND id = $2 AND deleted_at IS NULL', [live[0].id]))[0].n)).toBe(1);
    } finally {
      if (live) await ds.query('DELETE FROM alerts WHERE organization_id = $1 AND id = $2', [org, live[0].id]); // only the row this test inserted
      if (mine.length) await ds.query('DELETE FROM alert_analyses WHERE organization_id = $1 AND alert_id = $2 AND id = ANY($3::bigint[])', [org, la1.id, mine]); // only the ids this run inserted
    }
  });

  it('#176: a developer analysis on a fixture alert and a non-fixture ticket referencing it survive a reseed while the fixture v1 is repaired', async () => {
    const fx = (await allAlerts()).find((a) => a.fixtureKey === 'alert-fx-05') as { id: string; siteId: string };
    const [v1] = await rows('SELECT id FROM alert_analyses WHERE organization_id = $1 AND alert_id = $2 AND version = 1', [fx.id]);
    const before = (await rows('SELECT COALESCE(MAX(version), 0) m FROM alert_analyses WHERE organization_id = $1 AND alert_id = $2', [fx.id]))[0].m;
    let analysisId: string;
    const made = await http.post(`/api/v1/alerts/${fx.id}/analysis`).set(bearer(admin));
    if (made.status === 200) analysisId = made.body.id; // the API path
    else { // the API refuses a re-run on a fixture alert once the sim revision differs (409): insert what an older analyzer would have left
      expect(made.status).toBe(409);
      analysisId = String((await ds.query("INSERT INTO alert_analyses (organization_id, alert_id, version, cause_code, cause, confidence, evidence, explanation, recommendations, \"window\", coverage, analyzer_version, input_hash, simulated) SELECT organization_id, alert_id, $1, 'undetermined', 'dev', 0.5, evidence, 'dev', recommendations, \"window\", coverage, 'rules-v1', $2, true FROM alert_analyses WHERE id = $3 RETURNING id", [Number(before) + 1, `dev-176-${Date.now()}`, v1.id]))[0].id);
    }
    const ticket = (await http.post('/api/v1/tickets').set(bearer(admin)).send({ siteId: fx.siteId, alertId: fx.id, analysisId, title: 'Developer ticket #176' }).expect(201)).body;
    try {
      expect(ticket.analysisId).toBe(analysisId);
      const snap = async () => ({
        an: (await rows('SELECT * FROM alert_analyses WHERE organization_id = $1 AND id = $2', [analysisId]))[0],
        tk: (await rows('SELECT id, analysis_id, alert_id, updated_at FROM tickets WHERE organization_id = $1 AND id = $2', [ticket.id]))[0],
      });
      const b = await snap();
      expect(Number(b.an.version)).toBeGreaterThan(1);
      await ds.query("UPDATE alert_analyses SET cause_code = 'undetermined', cause = 'stale', analyzer_version = 'rule-based-v1' WHERE id = $1", [v1.id]);
      await runSeed(ds);
      expect(await snap()).toEqual(b);
      expect((await ds.query('SELECT cause_code, analyzer_version FROM alert_analyses WHERE id = $1', [v1.id]))[0]).toMatchObject({ analyzer_version: 'fixture-v1' });
      expect((await ds.query('SELECT cause_code FROM alert_analyses WHERE id = $1', [v1.id]))[0].cause_code).not.toBe('undetermined');
    } finally {
      await ds.query('DELETE FROM ticket_events WHERE ticket_id = $1', [ticket.id]);
      await ds.query('DELETE FROM tickets WHERE id = $1', [ticket.id]);
      await ds.query('DELETE FROM alert_analyses WHERE id = $1', [analysisId]); // only rows this test created
    }
  });

  it('a keyed alert outside the twelve keeps its later analysis versions', async () => {
    const [site] = await rows('SELECT id FROM sites WHERE organization_id = $1 LIMIT 1');
    await ds.query("INSERT INTO alerts (organization_id, site_id, device_id, type, severity, status, title, description, window_date, window_end, detected_at, last_detected_at, drop_pct, baseline_value, current_value, unit, threshold_pct, expected_slots, current_slots, baseline_days, fixture_key, sim_revision, simulated) VALUES ($1, $2, NULL, 'output_drop', 'thap', 'da_xu_ly', 'x', 'x', '2025-01-10', '2025-01-10', '2025-01-10', '2025-01-10', 1, 1, 1, 'kWh', 15, 1, 1, 7, 'alert-other-key', 0, true)", [org, site.id]);
    const [o] = await rows("SELECT id FROM alerts WHERE organization_id = $1 AND fixture_key = 'alert-other-key'");
    for (const v of [1, 2]) await ds.query("INSERT INTO alert_analyses (organization_id, alert_id, version, cause_code, cause, confidence, evidence, explanation, recommendations, \"window\", coverage, analyzer_version, input_hash, simulated) VALUES ($1, $2, $3, 'undetermined', 'c', 0.5, '[]', 'e', '[]', '{}', '{}', 'rules-v1', 'h', true)", [org, o.id, v]);
    await runSeed(ds);
    expect(Number((await rows('SELECT COUNT(*) n FROM alert_analyses WHERE organization_id = $1 AND alert_id = $2', [o.id]))[0].n)).toBe(2);
    await ds.query('DELETE FROM alert_analyses WHERE alert_id = $1', [o.id]);
    await ds.query('DELETE FROM alerts WHERE id = $1', [o.id]);
  });

  it('attachments: a row with another path and missing bytes is repaired in place; the photo is a decodable JPEG (SOI..EOI)', async () => {
    const [f] = await rows("SELECT id, relative_path FROM files WHERE organization_id = $1 AND original_name = 'BT-250116-0043-anh-hien-truong.jpg'");
    await ds.query("UPDATE files SET relative_path = 'organizations/x/tickets/legacy/other.jpg', mime_type = 'application/octet-stream' WHERE id = $1", [f.id]);
    await runSeed(ds);
    const dl = await http.get(`/api/v1/files/${f.id}/download`).set(bearer(admin)).buffer(true).parse((res, cb) => { const c: Buffer[] = []; res.on('data', (x: Buffer) => c.push(x)); res.on('end', () => cb(null, Buffer.concat(c))); }).expect(200);
    const b = dl.body as Buffer;
    expect([b.subarray(0, 2).toString('hex'), b.subarray(-2).toString('hex')]).toEqual(['ffd8', 'ffd9']);
    expect((await rows('SELECT mime_type FROM files WHERE organization_id = $1 AND id = $2', [f.id]))[0].mime_type).toBe('image/jpeg');
  });
});
