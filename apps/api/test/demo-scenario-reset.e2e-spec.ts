import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module';
import { setupApp } from '../src/app.setup';
import { loadEnv } from '../src/config/env';
import { FIXTURE_ALERT_KEY } from '../src/database/seeds/dtsolar-alerts';
import { bearer, loginToken } from './helpers';

loadEnv();
let app: INestApplication;
let http: ReturnType<typeof request>;
let ds: DataSource;
let admin: string;
let manager: string;
let tech: string;
let viewer: string;
let alertId: string;
let techId: string;
const RESET = '/api/v1/demo/scenario/reset';
const reset = (t: string) => http.post(RESET).set(bearer(t));
const q = async (sql: string, p: unknown[] = []) => (await ds.query(sql, p)) as Record<string, string>[];
const scenarioStatus = async () => (await q('SELECT status FROM alerts WHERE id = $1', [alertId]))[0].status;
/** Everything except the scenario alert: status + updated_at of every other alert, and every ticket that is not linked to it. */
const others = async () => ({
  alerts: await q('SELECT id, status, updated_at::text u FROM alerts WHERE organization_id = (SELECT organization_id FROM alerts WHERE id = $1) AND id <> $1 ORDER BY id', [alertId]),
  tickets: await q('SELECT id, status, updated_at::text u FROM tickets WHERE alert_id IS DISTINCT FROM $1 ORDER BY id', [alertId]),
  orgs: await q('SELECT id, is_demo, updated_at::text u FROM organizations ORDER BY id'),
});

/** The normal demo flow through the public API: analysis -> ticket -> assign -> Đang xử lý -> Chờ khách xác nhận -> Hoàn thành. */
async function runDemoFlow(): Promise<string> {
  await http.post(`/api/v1/alerts/${alertId}/analysis`).set(bearer(admin)).expect(200);
  const created = await http.post('/api/v1/tickets').set(bearer(admin)).send({ alertId, assigneeId: techId }).expect(201);
  const id = created.body.id as string;
  for (const status of ['dang_xu_ly', 'cho_khach_xac_nhan', 'hoan_thanh']) await http.post(`/api/v1/tickets/${id}/status`).set(bearer(admin)).send({ status }).expect(200);
  expect(await scenarioStatus()).toBe('da_xu_ly');
  return id;
}

beforeAll(async () => {
  app = (await Test.createTestingModule({ imports: [AppModule] }).compile()).createNestApplication();
  setupApp(app);
  await app.listen(0, '127.0.0.1');
  http = request(app.getHttpServer());
  ds = app.get(DataSource);
  [admin, manager, tech, viewer] = await Promise.all(['admin', 'manager', 'tech', 'viewer'].map((n) => loginToken(app, 'DTSOLAR', `${n}@dtsolar.vn`)));
  alertId = (await q("SELECT a.id FROM alerts a JOIN organizations o ON o.id = a.organization_id WHERE o.code = 'DTSOLAR' AND a.fixture_key = $1", [FIXTURE_ALERT_KEY]))[0].id;
  techId = (await q("SELECT id FROM users WHERE email = 'tech@dtsolar.vn'"))[0].id;
  await reset(admin).expect(200); // start from an open scenario whatever earlier specs left
});
afterAll(async () => {
  await reset(admin); // leave the shared seed the way it was found
  await app.close();
});

describe('POST /demo/scenario/reset', () => {
  it('reopens the completed scenario, lets the whole flow run again, and a second reset is a no-op', async () => {
    const first = await runDemoFlow();
    const before = await others();
    const ticketBefore = (await q('SELECT status, open_alert_id, completed_at::text c, updated_at::text u FROM tickets WHERE id = $1', [first]))[0];
    const eventsBefore = Number((await q('SELECT COUNT(*) n FROM ticket_events WHERE ticket_id = $1', [first]))[0].n);

    const r1 = await reset(admin).expect(200);
    expect(r1.body).toEqual({ reset: true, alertId, fixtureKey: FIXTURE_ALERT_KEY, alertStatus: 'mo' });
    expect(await scenarioStatus()).toBe('mo');
    // No deletes: the completed ticket and its history are untouched.
    expect((await q('SELECT status, open_alert_id, completed_at::text c, updated_at::text u FROM tickets WHERE id = $1', [first]))[0]).toEqual(ticketBefore);
    expect(Number((await q('SELECT COUNT(*) n FROM ticket_events WHERE ticket_id = $1', [first]))[0].n)).toBe(eventsBefore);
    expect(await others()).toEqual(before);

    // The alert is usable again: a NEW ticket is created (not the old one) and completes.
    const second = await runDemoFlow();
    expect(second).not.toBe(first);

    const r2 = await reset(admin).expect(200);
    expect(r2.body.reset).toBe(true);
    // Second reset with nothing to do: reset:false and no row changes.
    const snapshot = (await q('SELECT status, updated_at::text u FROM alerts WHERE id = $1', [alertId]))[0];
    const r3 = await reset(admin).expect(200);
    expect(r3.body).toEqual({ reset: false, alertId, fixtureKey: FIXTURE_ALERT_KEY, alertStatus: 'mo' });
    expect((await q('SELECT status, updated_at::text u FROM alerts WHERE id = $1', [alertId]))[0]).toEqual(snapshot);
  });

  it('does not touch other alerts, tickets or organizations', async () => {
    await q("UPDATE alerts SET status = 'da_xu_ly' WHERE id = $1", [alertId]);
    const before = await others();
    await reset(manager).expect(200); // MANAGER holds monitoring:simulate too
    expect(await scenarioStatus()).toBe('mo');
    expect(await others()).toEqual(before);
  });

  it('is 403 without monitoring:simulate (TECHNICIAN, VIEWER) and 401 without a token', async () => {
    await q("UPDATE alerts SET status = 'da_xu_ly' WHERE id = $1", [alertId]);
    await reset(tech).expect(403);
    await reset(viewer).expect(403);
    await http.post(RESET).expect(401);
    expect(await scenarioStatus()).toBe('da_xu_ly'); // refused calls changed nothing
    await reset(admin).expect(200);
  });

  it('is 404 (standard error shape) for a signed-up, non-demo organization', async () => {
    const code = `DS${Date.now().toString(36)}`.toUpperCase();
    const res = await http.post('/api/v1/auth/signup').send({ organizationName: 'Công ty Reset', organizationCode: code, fullName: 'Chủ', email: 'o@reset.vn', password: 'matkhau123' }).expect(201);
    const body = (await reset(res.body.accessToken as string).expect(404)).body;
    expect(body).toMatchObject({ statusCode: 404, error: expect.any(String), message: expect.any(String) });
    expect(await scenarioStatus()).toBe('mo');
  });

  it('is 404 when the demo org has no scenario alert (soft-deleted)', async () => {
    await q('UPDATE alerts SET deleted_at = now() WHERE id = $1', [alertId]);
    try { await reset(admin).expect(404); } finally { await q('UPDATE alerts SET deleted_at = NULL WHERE id = $1', [alertId]); }
  });
});
