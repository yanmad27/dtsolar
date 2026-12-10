import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module';
import { setupApp } from '../src/app.setup';
import { loadEnv } from '../src/config/env';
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
 * These specs assert the seed's absolute fixture state (60/94 tickets, sequence 78, no row after demo_now). A DB that already
 * served the demo or a journey (re-arm, an analysis or ticket made through the API) holds rows written after demo_now, which are
 * not fixtures. Remove exactly those (anything stamped after demo_now, plus live alerts without a fixture_key) so the specs see
 * the fixture state; nothing the seed owns is touched and no assertion changes.
 */
async function dropLiveRows() {
  const after = (cols: string) => `GREATEST(${cols}) > ?`;
  const live = await ds.query(`SELECT id FROM tickets WHERE organization_id = ? AND (${after('created_at, updated_at, COALESCE(completed_at, 0)')} OR alert_id IN (SELECT id FROM alerts WHERE organization_id = ? AND fixture_key IS NULL))`, [org, DEMO_NOW, org]) as { id: string }[];
  const ids = live.map((r) => r.id);
  if (ids.length) {
    const marks = ids.map(() => '?').join(',');
    await ds.query(`DELETE FROM ticket_events WHERE organization_id = ? AND ticket_id IN (${marks})`, [org, ...ids]);
    await ds.query(`DELETE FROM files WHERE organization_id = ? AND entity_type = 'ticket' AND entity_id IN (${marks})`, [org, ...ids]);
    await ds.query(`DELETE FROM tickets WHERE organization_id = ? AND id IN (${marks})`, [org, ...ids]);
  }
  await ds.query(`DELETE FROM ticket_events WHERE organization_id = ? AND ${after('created_at, updated_at')}`, [org, DEMO_NOW]);
  await ds.query(`DELETE FROM alert_analyses WHERE organization_id = ? AND (${after('created_at, updated_at')} OR alert_id IN (SELECT id FROM alerts WHERE organization_id = ? AND fixture_key IS NULL))`, [org, DEMO_NOW, org]);
  await ds.query(`DELETE FROM alert_seen_states WHERE organization_id = ? AND (${after('seen_at, created_at')} OR alert_id IN (SELECT id FROM alerts WHERE organization_id = ? AND fixture_key IS NULL))`, [org, DEMO_NOW, org]);
  await ds.query('DELETE FROM alerts WHERE organization_id = ? AND fixture_key IS NULL', [org]);
  // Sequences fall back to the highest code still present per day (the fixtures).
  await ds.query(`UPDATE ticket_sequences s SET s.last_value = COALESCE((SELECT MAX(CAST(SUBSTRING(t.code, 11) AS UNSIGNED)) FROM tickets t WHERE t.organization_id = s.organization_id AND SUBSTRING(t.code, 4, 6) = s.day), 0) WHERE s.organization_id = ?`, [org]);
}
const get = async (url: string, token = admin) => (await http.get(`/api/v1${url}`).set(bearer(token)).expect(200)).body;

/** Row checksums of everything F4d owns (updated_at included, so any touched row changes it) + the other org's rows. */
async function snapshot() {
  const t = async (table: string, cols: string, where = 'organization_id = ?') => {
    const [r] = (await ds.query(`SELECT COUNT(*) n, COALESCE(SUM(CRC32(CONCAT_WS('|', ${cols}))), 0) crc FROM \`${table}\` WHERE ${where}`, where.includes('?') ? [org] : [])) as Record<string, string>[];
    return r;
  };
  return {
    alerts: await t('alerts', 'id, fixture_key, site_id, device_id, type, severity, status, detail, detected_at, seen_at, created_at, updated_at, deleted_at'),
    analyses: await t('alert_analyses', 'id, alert_id, version, cause_code, cause, confidence, evidence, explanation, recommendations, input_hash, created_at, updated_at'),
    seen: await t('alert_seen_states', 'id, user_id, alert_id, seen_at, created_at'),
    tickets: await t('tickets', 'id, code, site_id, alert_id, open_alert_id, status, priority, assignee_id, due_date, notes, checklist, completed_at, created_at, updated_at, deleted_at'),
    events: await t('ticket_events', 'id, ticket_id, type, from_status, to_status, assignee_id, created_at, updated_at'),
    files: await t('files', 'id, entity_id, original_name, stored_name, file_size, created_at, updated_at'),
    sequences: await t('ticket_sequences', '`day`, `last_value`'),
    // Only the 6 technicians of this seed: the runner's own loop re-saves the 4 base users (touching their updated_at) on every run.
    users: await t('users', 'id, email, role_id, full_name, password_hash, created_at, updated_at', "organization_id = ? AND email IN ('hung.nguyen@dtsolar.vn', 'duy.pham@dtsolar.vn', 'hai.vo@dtsolar.vn', 'tam.tran@dtsolar.vn', 'nam.do@dtsolar.vn', 'phuc.le@dtsolar.vn')"),
    orgs: await t('organizations', 'id, demo_now, last_detection_at', '1 = 1'),
    otherAlerts: await t('alerts', 'id, updated_at', 'organization_id <> ?'),
    otherTickets: await t('tickets', 'id, updated_at', 'organization_id <> ?'),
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
  await dropLiveRows();
  admin = await loginToken(app, 'DTSOLAR', 'admin@dtsolar.vn');
});
afterAll(async () => { await app.close(); });

describe('F4d seed: authored alerts, analyses and bell', () => {
  it('GET /alerts lists the 12 authored rows newest first, with the 02 "type (detail)" cells', async () => {
    const r = await get('/alerts?pageSize=20');
    expect(r.total).toBe(12);
    expect(r.items.map((a: { detectedAt: string }) => a.detectedAt)).toEqual([...r.items.map((a: { detectedAt: string }) => a.detectedAt)].sort().reverse());
    const row = (a: Record<string, unknown>) => [a.siteName, a.deviceCode, a.type, a.severity, a.status, a.detectedAt, a.detail, a.seenAt];
    expect(r.items.slice(0, 4).map(row)).toEqual([
      ['NM ĐMT Long An 1', 'INV-02', 'output_drop', 'cao', 'mo', '2025-01-20T02:24:00.000Z', { type: 'output_drop', dropPercent: 18.7, baselineDays: 7 }, null],
      ['Kho lạnh Bình Dương', 'INV-03', 'inverter_offline', 'trung_binh', 'mo', '2025-01-20T01:57:00.000Z', { type: 'inverter_offline', deviceCode: 'INV-03', durationMinutes: 15, exceeds: true }, null],
      ['Nhà máy Cần Thơ', 'INV-01', 'high_temperature', 'trung_binh', 'mo', '2025-01-19T09:12:00.000Z', { type: 'high_temperature', deviceCode: 'INV-01', temperatureC: 78, thresholdC: 75 }, null],
      ['Trang trại Tây Ninh', null, 'scheduled_maintenance', 'thap', 'mo', '2025-01-19T03:05:00.000Z', { type: 'scheduled_maintenance', dueInDays: 3 }, '2025-01-20T01:00:00.000Z'],
    ]);
    const key = (n: number) => r.items.find((a: { fixtureKey: string }) => a.fixtureKey === (n === 1 ? 'alert-la1-output-drop' : `alert-fx-${String(n).padStart(2, '0')}`));
    expect([5, 6, 7, 8, 9, 10, 11, 12].map((n) => [key(n).severity, key(n).status, key(n).deviceCode, key(n).detectedAt])).toEqual([
      ['trung_binh', 'mo', 'INV-02', '2025-01-18T07:26:00.000Z'], ['thap', 'da_xu_ly', 'INV-01', '2025-01-18T02:18:00.000Z'], ['thap', 'mo', 'INV-07', '2025-01-17T08:40:00.000Z'],
      ['thap', 'da_xu_ly', 'INV-02', '2025-01-16T04:07:00.000Z'], ['cao', 'mo', 'INV-02', '2025-01-16T02:10:00.000Z'], ['trung_binh', 'da_xu_ly', 'INV-02', '2025-01-15T06:20:00.000Z'],
      ['thap', 'da_xu_ly', 'INV-01', '2025-01-15T00:55:00.000Z'], ['thap', 'da_xu_ly', 'INV-01', '2025-01-14T09:30:00.000Z'],
    ]);
    expect(r.summary).toMatchObject({ open: 7, bySeverity: { cao: 2, trung_binh: 3, thap: 2 } });
    expect(r.lastDetectionAt).toBe('2025-01-20T03:30:00.000Z');
  });

  it('every alert opens with a non-empty fixture-v1 analysis; alert-la1-output-drop matches spec 6.1', async () => {
    const list = (await get('/alerts?pageSize=20')).items as { id: string; fixtureKey: string; latestAnalysisId: string | null }[];
    expect(list.every((a) => a.latestAnalysisId)).toBe(true);
    for (const a of list) {
      const an = (await get(`/alerts/${a.id}/analyses`)) as { items?: Record<string, unknown>[] } | Record<string, unknown>[];
      const first = (Array.isArray(an) ? an : an.items!)[0] as { analyzerVersion: string; cause: string; explanation: string; evidenceSummary: string; recommendations: unknown[] };
      expect(first.analyzerVersion).toBe('fixture-v1');
      expect([first.cause, first.explanation, first.evidenceSummary].every((x) => x.length > 0) && first.recommendations.length >= 2).toBe(true);
    }
    const la1 = list.find((a) => a.fixtureKey === 'alert-la1-output-drop')!;
    const raw = await get(`/alerts/${la1.id}/analyses`);
    const a1 = (Array.isArray(raw) ? raw : raw.items)[0];
    expect(a1).toMatchObject({
      version: 1, causeCode: 'soiling', confidence: 0.86, confidencePct: 86, analyzerVersion: 'fixture-v1',
      cause: 'Hiệu suất một nhóm chuỗi (string) giảm do bụi bẩn bám trên bề mặt tấm pin.',
      evidenceSummary: expect.stringContaining('nhóm chuỗi S3–S4 (khu vực phía Tây) có hiệu suất thấp hơn ~20–24%'),
      explanation: expect.stringContaining('Sản lượng toàn công trình giảm 18,7%'),
      window: { date: '2025-01-20', start: '2025-01-19T02:24:00.000Z', end: '2025-01-20T02:24:00.000Z' },
    });
    expect(a1.recommendations.map((r: { step: number }) => r.step)).toEqual([1, 2, 3]);
    expect(a1.evidence.map((e: { key: string }) => e.key)).toEqual(['peer_energy', 'irradiation', 'inverter_temperature']);
  });

  it('the bell shows exactly 3 unseen open alerts (#1-#3) to every DTSOLAR user', async () => {
    const r = await get('/notifications');
    expect(r.unseenCount).toBe(3);
    expect(r.items.filter((i: { seen: boolean }) => !i.seen).map((i: { detectedAt: string }) => i.detectedAt)).toEqual(['2025-01-20T02:24:00.000Z', '2025-01-20T01:57:00.000Z', '2025-01-19T09:12:00.000Z']);
    const mgr = await loginToken(app, 'DTSOLAR', 'manager@dtsolar.vn');
    expect((await get('/notifications', mgr)).unseenCount).toBe(3);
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
    const r = await get(`/tickets?${W7}&pageSize=1`);
    expect(r.total).toBe(60);
    expect(r.summary).toMatchObject({ open: 24, inProgress: 12, overdue: 4, completed: 38, previous: { open: 21, inProgress: 11, overdue: 6, completed: 32 } });
    expect(r.summary.byStatus).toEqual({ moi_tao: 6, dang_xu_ly: 12, cho_khach_xac_nhan: 4, hoan_thanh: 38 });
    expect(await rows('SELECT COUNT(*) n FROM tickets WHERE organization_id = ?')).toEqual([{ n: '94' }]);
    // The default window (no from/to) is the same 7 VN days ending today (demo clock).
    expect((await get('/tickets?pageSize=1')).summary).toMatchObject({ open: 24, inProgress: 12, overdue: 4, completed: 38 });
  });

  it('the 12 visible cards are the first three of their column (updated_at desc, id desc)', async () => {
    const expected: Record<string, string[]> = {
      moi_tao: ['BT-250120-0078', 'BT-250120-0076', 'BT-250119-0075'],
      dang_xu_ly: ['BT-250116-0043', 'BT-250118-0067', 'BT-250118-0065'],
      cho_khach_xac_nhan: ['BT-250115-0038', 'BT-250114-0032', 'BT-250114-0031'],
      hoan_thanh: ['BT-250113-0027', 'BT-250113-0026', 'BT-250112-0022'],
    };
    for (const [status, codes] of Object.entries(expected)) {
      const r = await get(`/tickets?${W7}&status=${status}&pageSize=3`);
      expect(r.items.map((t: { code: string }) => t.code)).toEqual(codes);
    }
    const c = (await get(`/tickets?${W7}&status=moi_tao&pageSize=3`)).items[0];
    expect(c).toMatchObject({ priority: 'cao', siteName: 'NM ĐMT Long An 1', title: 'Cảnh báo giảm sản lượng bất thường (string 3)', assignee: { fullName: 'Nguyễn Văn Hưng' }, dueDate: '2025-01-22' });
    const done = (await get(`/tickets?${W7}&status=hoan_thanh&pageSize=3`)).items[2];
    expect(done).toMatchObject({ priority: 'thap', siteName: 'Trạm mái Cần Thơ', dueDate: '2025-01-13', completedAt: '2025-01-14T02:40:00.000Z' });
  });

  it('BT-250116-0043 drawer: stepper times, due today, customer, checklist 3/5, note, 2 attachments, linked alert', async () => {
    const list = await get(`/tickets?${W7}&status=dang_xu_ly&pageSize=3`);
    const d = await get(`/tickets/${list.items[0].id}`);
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
    const od = (await get('/tickets?pageSize=100')).items.filter((t: { overdue: boolean }) => t.overdue).map((t: { code: string }) => t.code).sort();
    expect(od).toEqual(['BT-250108-0002', 'BT-250109-0003', 'BT-250114-0031', 'BT-250114-0032']);
  });

  it('ticket_sequences continue after the fixtures: the next live ticket is BT-250120-0079', async () => {
    expect(await rows("SELECT `last_value` FROM ticket_sequences WHERE organization_id = ? AND day = '250120'")).toEqual([{ last_value: 78 }]);
    const site = (await get('/sites?pageSize=1')).items[0].id;
    const t = (await http.post('/api/v1/tickets').set(bearer(admin)).send({ siteId: site, title: 'Phiếu thử nghiệm seed' }).expect(201)).body;
    expect(t.code).toBe('BT-250120-0079');
    expect(new Date(t.createdAt).getTime()).toBeLessThanOrEqual(DEMO_NOW.getTime());
    await ds.query('DELETE FROM ticket_events WHERE organization_id = ? AND ticket_id = ?', [org, t.id]);
    await ds.query('DELETE FROM tickets WHERE organization_id = ? AND id = ?', [org, t.id]);
    await ds.query("UPDATE ticket_sequences SET `last_value` = 78 WHERE organization_id = ? AND day = '250120'", [org]);
  });
});

describe('F4d seed: invariants', () => {
  it('nothing is dated after demo_now', async () => {
    const q = async (sql: string) => Number((await rows(sql, [DEMO_NOW]))[0].n);
    expect(await q('SELECT COUNT(*) n FROM alerts WHERE organization_id = ? AND deleted_at IS NULL AND GREATEST(detected_at, last_detected_at, COALESCE(seen_at, 0), created_at, updated_at) > ?')).toBe(0);
    expect(await q('SELECT COUNT(*) n FROM alert_analyses WHERE organization_id = ? AND GREATEST(created_at, updated_at) > ?')).toBe(0);
    expect(await q('SELECT COUNT(*) n FROM alert_seen_states WHERE organization_id = ? AND GREATEST(seen_at, created_at) > ?')).toBe(0);
    expect(await q('SELECT COUNT(*) n FROM tickets WHERE organization_id = ? AND GREATEST(created_at, updated_at, COALESCE(completed_at, 0)) > ?')).toBe(0);
    expect(await q('SELECT COUNT(*) n FROM ticket_events WHERE organization_id = ? AND GREATEST(created_at, updated_at) > ?')).toBe(0);
    expect(await q("SELECT COUNT(*) n FROM files WHERE organization_id = ? AND entity_type = 'ticket' AND GREATEST(created_at, updated_at) > ?")).toBe(0);
    expect(await q("SELECT COUNT(*) n FROM users WHERE organization_id = ? AND email IN ('hung.nguyen@dtsolar.vn', 'duy.pham@dtsolar.vn', 'hai.vo@dtsolar.vn', 'tam.tran@dtsolar.vn', 'nam.do@dtsolar.vn', 'phuc.le@dtsolar.vn') AND created_at > ?")).toBe(0);
  });

  it('a re-run is a no-op (row checksums, updated_at included, are unchanged) and leaves other orgs untouched', async () => {
    const before = await snapshot();
    await runSeed(ds);
    expect(await snapshot()).toEqual(before);
  });

  it('an old dev DB converges: a stale fixture alert/analysis and a wrong ticket are repaired in place', async () => {
    const [la1] = await rows("SELECT id FROM alerts WHERE organization_id = ? AND fixture_key = 'alert-la1-output-drop'");
    const [an] = await rows('SELECT id FROM alert_analyses WHERE organization_id = ? AND alert_id = ? AND version = 1', [la1.id]);
    const [tk] = await rows("SELECT id FROM tickets WHERE organization_id = ? AND code = 'BT-250116-0043'");
    await ds.query("UPDATE alerts SET severity = 'thap', detected_at = '2026-12-09 03:00:00', window_date = '2026-12-09', detail = NULL, status = 'da_xu_ly' WHERE id = ?", [la1.id]);
    await ds.query("UPDATE alert_analyses SET analyzer_version = 'rule-based-v1', cause_code = 'undetermined', cause = 'x' WHERE id = ?", [an.id]);
    await ds.query("UPDATE tickets SET status = 'moi_tao', priority = 'thap', open_alert_id = NULL WHERE id = ?", [tk.id]);
    await ds.query("DELETE FROM ticket_events WHERE ticket_id = ? AND type = 'status_changed'", [tk.id]);
    const staleDay = new Date(Date.now() - Math.floor(Math.random() * 3000) * 86_400_000).toISOString().slice(0, 10); // soft-deleted rows keep their dedup key: a fresh day per run
    await ds.query("INSERT INTO alerts (organization_id, site_id, device_id, type, severity, status, title, description, window_date, window_end, detected_at, last_detected_at, drop_pct, baseline_value, current_value, unit, threshold_pct, expected_slots, current_slots, baseline_days, sim_revision, simulated) SELECT organization_id, site_id, device_id, 'output_drop', 'cao', 'mo', 'Sản lượng giảm bất thường', 'd', ?, NOW(), NOW(), NOW(), 20, 1, 1, 'kWh', 15, 1, 1, 7, 0, 1 FROM alerts WHERE id = ?", [staleDay, la1.id]);
    await runSeed(ds);
    const [fixed] = (await ds.query('SELECT severity, status, detected_at, detail FROM alerts WHERE id = ?', [la1.id])) as Record<string, string>[];
    expect(fixed).toMatchObject({ severity: 'cao', status: 'mo' });
    expect(new Date(fixed.detected_at).toISOString()).toBe('2025-01-20T02:24:00.000Z');
    expect((await ds.query('SELECT analyzer_version, cause_code FROM alert_analyses WHERE id = ?', [an.id]))[0]).toEqual({ analyzer_version: 'fixture-v1', cause_code: 'soiling' });
    expect((await ds.query('SELECT status, priority, open_alert_id IS NOT NULL AS linked FROM tickets WHERE id = ?', [tk.id]))[0]).toMatchObject({ status: 'dang_xu_ly', priority: 'cao' });
    expect(Number((await ds.query('SELECT open_alert_id IS NOT NULL AS linked FROM tickets WHERE id = ?', [tk.id]))[0].linked)).toBe(1);
    expect(await ds.query('SELECT type FROM ticket_events WHERE ticket_id = ? ORDER BY id', [tk.id])).toEqual([{ type: 'created' }, { type: 'assigned' }, { type: 'status_changed' }]);
    expect((await get('/alerts?pageSize=1')).total).toBe(13); // the unkeyed detector-style row is never deleted by the seed
    await ds.query("DELETE FROM alerts WHERE organization_id = ? AND fixture_key IS NULL", [org]);
    expect((await get(`/tickets?${W7}&pageSize=1`)).summary).toMatchObject({ open: 24, inProgress: 12, overdue: 4, completed: 38 });
  });
});

describe('F4d seed: reseed repairs fixture-owned state only', () => {
  it('re-analysing alert #1 (v2) and marking it seen are undone by a reseed; an unkeyed detector-style alert (simulated, detector title) after demo_now survives', async () => {
    const la1 = (await get('/alerts?pageSize=20')).items.find((a: { fixtureKey: string }) => a.fixtureKey === 'alert-la1-output-drop');
    // (the API refuses a re-run on a fixture alert with 409 once the sim revision differs; an old DB can still hold a v2 from the rule-based analyzer)
    await ds.query("INSERT INTO alert_analyses (organization_id, alert_id, version, cause_code, cause, confidence, evidence, explanation, recommendations, `window`, coverage, analyzer_version, input_hash, simulated) SELECT organization_id, alert_id, 2, 'undetermined', 'v2 stub', 0.5, evidence, 'v2', recommendations, `window`, coverage, 'rules-v1', 'x', 1 FROM alert_analyses WHERE alert_id = ? AND version = 1", [la1.id]);
    await http.post(`/api/v1/alerts/${la1.id}/seen`).set(bearer(admin)).expect(200);
    expect((await get('/notifications')).unseenCount).toBe(2);
    const [{ site_id }] = await ds.query('SELECT site_id FROM alerts WHERE id = ?', [la1.id]);
    const day = new Date(Date.now() - (4000 + Math.floor(Math.random() * 3000)) * 86_400_000).toISOString().slice(0, 10);
    await ds.query("INSERT INTO alerts (organization_id, site_id, device_id, type, severity, status, title, description, window_date, window_end, detected_at, last_detected_at, drop_pct, baseline_value, current_value, unit, threshold_pct, expected_slots, current_slots, baseline_days, sim_revision, simulated) VALUES (?, ?, NULL, 'output_drop', 'cao', 'mo', 'Sản lượng giảm bất thường', 'live', ?, NOW(), NOW(), NOW(), 20, 1, 1, 'kWh', 15, 1, 1, 7, 0, 1)", [org, site_id, day]);
    await runSeed(ds);
    const an = (await get(`/alerts/${la1.id}/analyses`)).items;
    expect(an.map((x: { version: number }) => x.version)).toEqual([1]);
    expect(an[0]).toMatchObject({ causeCode: 'soiling', confidence: 0.86, analyzerVersion: 'fixture-v1' });
    expect((await get('/notifications')).unseenCount).toBe(4); // the live alert is open and unseen: it counts
    expect(Number((await rows("SELECT COUNT(*) n FROM alerts WHERE organization_id = ? AND description = 'live' AND deleted_at IS NULL"))[0].n)).toBe(1);
    await ds.query("DELETE FROM alerts WHERE organization_id = ? AND description = 'live'", [org]);
  });

  it('a keyed alert outside the twelve keeps its later analysis versions', async () => {
    const [site] = await rows('SELECT id FROM sites WHERE organization_id = ? LIMIT 1');
    await ds.query("INSERT INTO alerts (organization_id, site_id, device_id, type, severity, status, title, description, window_date, window_end, detected_at, last_detected_at, drop_pct, baseline_value, current_value, unit, threshold_pct, expected_slots, current_slots, baseline_days, fixture_key, sim_revision, simulated) VALUES (?, ?, NULL, 'output_drop', 'thap', 'da_xu_ly', 'x', 'x', '2025-01-10', '2025-01-10', '2025-01-10', '2025-01-10', 1, 1, 1, 'kWh', 15, 1, 1, 7, 'alert-other-key', 0, 1)", [org, site.id]);
    const [o] = await rows("SELECT id FROM alerts WHERE organization_id = ? AND fixture_key = 'alert-other-key'");
    for (const v of [1, 2]) await ds.query("INSERT INTO alert_analyses (organization_id, alert_id, version, cause_code, cause, confidence, evidence, explanation, recommendations, `window`, coverage, analyzer_version, input_hash, simulated) VALUES (?, ?, ?, 'undetermined', 'c', 0.5, '[]', 'e', '[]', '{}', '{}', 'rules-v1', 'h', 1)", [org, o.id, v]);
    await runSeed(ds);
    expect(Number((await rows('SELECT COUNT(*) n FROM alert_analyses WHERE organization_id = ? AND alert_id = ?', [o.id]))[0].n)).toBe(2);
    await ds.query('DELETE FROM alert_analyses WHERE alert_id = ?', [o.id]);
    await ds.query('DELETE FROM alerts WHERE id = ?', [o.id]);
  });

  it('attachments: a row with another path and missing bytes is repaired in place; the photo is a decodable JPEG (SOI..EOI)', async () => {
    const [f] = await rows("SELECT id, relative_path FROM files WHERE organization_id = ? AND original_name = 'BT-250116-0043-anh-hien-truong.jpg'");
    await ds.query("UPDATE files SET relative_path = 'organizations/x/tickets/legacy/other.jpg', mime_type = 'application/octet-stream' WHERE id = ?", [f.id]);
    await runSeed(ds);
    const dl = await http.get(`/api/v1/files/${f.id}/download`).set(bearer(admin)).buffer(true).parse((res, cb) => { const c: Buffer[] = []; res.on('data', (x: Buffer) => c.push(x)); res.on('end', () => cb(null, Buffer.concat(c))); }).expect(200);
    const b = dl.body as Buffer;
    expect([b.subarray(0, 2).toString('hex'), b.subarray(-2).toString('hex')]).toEqual(['ffd8', 'ffd9']);
    expect((await rows('SELECT mime_type FROM files WHERE organization_id = ? AND id = ?', [f.id]))[0].mime_type).toBe('image/jpeg');
  });
});
