import 'reflect-metadata';
import { Logger, type INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { APP_LOG_LIMITS, type LogEntryDto } from '@dt/shared';
import { loadEnv } from '../src/config/env';
import { bearer, loginToken } from './helpers';

loadEnv();
process.env.LOG_LEVEL = 'log'; // access lines are `log` level
process.env.LOG_FORMAT = 'json';

let app: INestApplication;
let ds: DataSource;
let http: ReturnType<typeof request>;
const stamp = Date.now().toString(36);
const id = (n: string) => `logs-${stamp}-${n}`;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const q = async (sql: string, p: unknown[] = []) => (await ds.query(sql, p)) as Record<string, any>[];
const flush = async () => { const { LogsWriterService } = await import('../src/modules/logs/logs-writer.service'); await app.get(LogsWriterService).flush(); };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe('logs persistence + API', () => {
  let owner: string; let ownerB: string; let manager: string; let viewer: string;
  let stdout: jest.SpyInstance;
  beforeAll(async () => {
    stdout = jest.spyOn(process.stdout, 'write').mockImplementation((() => true) as never);
    const { AppModule } = await import('../src/app.module');
    const { setupApp } = await import('../src/app.setup');
    app = (await Test.createTestingModule({ imports: [AppModule] }).compile()).createNestApplication();
    setupApp(app);
    await app.init();
    await app.listen(0, '127.0.0.1');
    http = request(app.getHttpServer());
    ds = app.get(DataSource);
    owner = await loginToken(app, 'DTSOLAR', 'admin@dtsolar.vn');
    ownerB = await loginToken(app, 'DEMO2', 'admin@demo2.vn');
    manager = await loginToken(app, 'DTSOLAR', 'manager@dtsolar.vn');
    viewer = await loginToken(app, 'DTSOLAR', 'viewer@dtsolar.vn');
  }, 60000);
  afterAll(async () => { await flush(); await app.close(); stdout.mockRestore(); });

  it('rows of a known request are found by trace, session and user; a job enqueued by it keeps the trace', async () => {
    const trace = id('trace0001'); const session = id('sess0001');
    await http.post('/api/v1/maintenance/jobs/purge-refresh-tokens').set(bearer(owner)).set('X-Request-Id', trace).set('X-Session-Id', session).send({}).expect(202);
    // Run the job in-process (same method as worker.e2e): the processor restores the context, so its completion line carries the trace.
    const { MaintenanceProcessor } = await import('../src/modules/maintenance/maintenance.processor');
    const { AppConfig } = await import('../src/config/config.module');
    const proc = new MaintenanceProcessor(app.get(AppConfig), ds);
    await proc.onModuleInit();
    try {
      let rows: LogEntryDto[] = [];
      for (let i = 0; i < 40; i++) {
        await flush();
        rows = (await http.get(`/api/v1/logs/trace/${trace}`).set(bearer(owner)).expect(200)).body as LogEntryDto[];
        if ((await q('SELECT id FROM app_logs WHERE trace_id = $1 AND job_name IS NOT NULL AND message LIKE \'%completed%\'', [trace])).length) break;
        await sleep(250);
      }
      expect(rows.some((r) => r.method === 'POST' && r.status === 202 && r.path === '/api/v1/maintenance/jobs/purge-refresh-tokens')).toBe(true);
      // This system job has no organization (enqueued without a tenant user), so its line is hidden from the org-scoped API but stored with the trace for operators.
      expect(rows.some((r) => r.jobName === 'maintenance.purge-refresh-tokens')).toBe(false);
      expect(await q("SELECT id FROM app_logs WHERE trace_id = $1 AND job_name = 'maintenance.purge-refresh-tokens' AND message LIKE '%completed%'", [trace])).toHaveLength(1);
    } finally { await proc.onModuleDestroy(); }
    const bySession = (await http.get(`/api/v1/logs?sessionId=${session}`).set(bearer(owner)).expect(200)).body as { items: LogEntryDto[] };
    expect(bySession.items.length).toBeGreaterThan(0);
    const userId = bySession.items[0].userId!;
    const byUser = (await http.get(`/api/v1/logs?userId=${userId}&traceId=${trace}`).set(bearer(owner)).expect(200)).body as { items: LogEntryDto[] };
    expect(byUser.items.length).toBeGreaterThan(0);
    const { LogQueryService } = await import('../src/modules/logs/log-query.service');
    const own = await app.get(LogQueryService, { strict: false }).recentForUser({ orgId: (await q('SELECT organization_id AS o FROM app_logs WHERE trace_id = $1 LIMIT 1', [trace]))[0].o, userId, sessionId: session, sinceMinutes: 30 });
    expect(own.some((r) => r.traceId === trace)).toBe(true);
  }, 60000);

  it('pre-auth rows appear in recentForUser only by session/trace, with limited fields', async () => {
    const trace = id('pre00001'); const session = id('presess1');
    await http.post('/api/v1/auth/login').set('X-Request-Id', trace).set('X-Session-Id', session).send({ organizationCode: 'DTSOLAR', email: 'nobody@x.vn', password: 'wrong-pass-123' }).expect(401);
    await flush();
    const { LogQueryService } = await import('../src/modules/logs/log-query.service');
    const svc = app.get(LogQueryService, { strict: false });
    const org = (await q('SELECT id FROM organizations WHERE code = $1', ['DTSOLAR']))[0].id as string;
    const hit = await svc.recentForUser({ orgId: org, userId: '1', sessionId: session, sinceMinutes: 30 });
    const row = hit.find((r) => r.traceId === trace);
    expect(row).toMatchObject({ status: 401, fields: null, stack: null, userId: null });
    expect((await svc.recentForUser({ orgId: org, userId: '1', sinceMinutes: 30 })).some((r) => r.traceId === trace)).toBe(false);
    expect((await svc.recentForUser({ orgId: org, userId: '1', traceIds: [trace], sinceMinutes: 30 })).some((r) => r.traceId === trace)).toBe(false); // pre-auth rows match by session only
    // the wrong password never reaches storage
    expect(JSON.stringify(await q('SELECT message, fields FROM app_logs WHERE trace_id = $1', [trace]))).not.toContain('wrong-pass-123');
  });

  it('isolation and permissions: org B sees nothing of org A; MANAGER and VIEWER get 403; no auth 401', async () => {
    const trace = id('iso00001');
    await http.get('/api/v1/auth/me').set(bearer(owner)).set('X-Request-Id', trace).expect(200);
    await flush();
    expect(((await http.get(`/api/v1/logs/trace/${trace}`).set(bearer(owner)).expect(200)).body as unknown[]).length).toBeGreaterThan(0);
    expect((await http.get(`/api/v1/logs/trace/${trace}`).set(bearer(ownerB)).expect(200)).body).toEqual([]);
    expect((await http.get(`/api/v1/logs?traceId=${trace}`).set(bearer(ownerB)).expect(200)).body.items).toEqual([]);
    for (const t of [manager, viewer]) { await http.get('/api/v1/logs').set(bearer(t)).expect(403); await http.get(`/api/v1/logs/trace/${trace}`).set(bearer(t)).expect(403); }
    await http.get('/api/v1/logs').expect(401);
  });

  it('does not persist health or anonymous 2xx; truncates; never stores secrets', async () => {
    const hTrace = id('health01');
    await http.get('/api/v1/health').set('X-Request-Id', hTrace).expect(200);
    const log = new Logger('LogsE2E');
    log.warn(`oops Authorization: Bearer abc.def-secretvalue1234567890 password=hunter2-secret ${'x'.repeat(5000)}`, { password: 'hunter2-secret', big: 'y'.repeat(20000) });
    await flush();
    expect(await q('SELECT id FROM app_logs WHERE trace_id = $1', [hTrace])).toHaveLength(0);
    const rows = await q("SELECT * FROM app_logs WHERE context = 'LogsE2E' ORDER BY id DESC LIMIT 1");
    expect(rows).toHaveLength(1);
    expect(rows[0].message.length).toBeLessThanOrEqual(APP_LOG_LIMITS.message);
    expect(Buffer.byteLength(JSON.stringify(rows[0].fields))).toBeLessThanOrEqual(APP_LOG_LIMITS.fields);
    const all = JSON.stringify(rows);
    expect(all).not.toContain('hunter2-secret');
    expect(all).not.toContain('secretvalue1234567890');
  });

  it('GET /logs rules: default window, 14-day range, q needs from, cursor paging, limit cap', async () => {
    const day = 86_400_000;
    const old = new Date(Date.now() - 3 * day);
    const trace = id('win00001');
    await ds.query("INSERT INTO app_logs (ts, level, source, message, trace_id, organization_id) SELECT $1::timestamptz, 'warn', 'api', 'old-window-row', $2, id FROM organizations WHERE code = 'DTSOLAR'", [old, trace]);
    expect((await http.get(`/api/v1/logs?traceId=${trace}`).set(bearer(owner)).expect(200)).body.items).toHaveLength(0);
    const from = new Date(Date.now() - 5 * day).toISOString();
    expect((await http.get(`/api/v1/logs?traceId=${trace}&from=${from}&q=old-window`).set(bearer(owner)).expect(200)).body.items).toHaveLength(1);
    // Message search is case- and accent-insensitive (core ciLike), and LIKE wildcards in the term are literal.
    expect((await http.get(`/api/v1/logs?traceId=${trace}&from=${from}&q=OLD-Window`).set(bearer(owner)).expect(200)).body.items).toHaveLength(1);
    expect((await http.get(`/api/v1/logs?traceId=${trace}&from=${from}&q=old%25window`).set(bearer(owner)).expect(200)).body.items).toHaveLength(0);
    // Oversized ids never reach PG (#315): userId is an empty result, the cursor id part is a 400, not a 500.
    expect((await http.get('/api/v1/logs?userId=9223372036854775808').set(bearer(owner)).expect(200)).body).toEqual({ items: [], nextCursor: null });
    await http.get('/api/v1/logs?cursor=1700000000000.9223372036854775808').set(bearer(owner)).expect(400);
    await http.get('/api/v1/logs?q=old-window').set(bearer(owner)).expect(400);
    await http.get(`/api/v1/logs?from=${new Date(Date.now() - 20 * day).toISOString()}`).set(bearer(owner)).expect(400);
    await http.get('/api/v1/logs?limit=9999&level=bogus').set(bearer(owner)).expect(400);
    const p1 = (await http.get('/api/v1/logs?limit=2').set(bearer(owner)).expect(200)).body as { items: LogEntryDto[]; nextCursor: string | null };
    expect(p1.items).toHaveLength(2);
    expect(p1.nextCursor).toBeTruthy();
    const p2 = (await http.get(`/api/v1/logs?limit=2&cursor=${p1.nextCursor}`).set(bearer(owner)).expect(200)).body as { items: LogEntryDto[] };
    expect(p2.items.map((r) => r.id)).not.toEqual(expect.arrayContaining(p1.items.map((r) => r.id)));
    expect((await http.get('/api/v1/logs?limit=9999').set(bearer(owner)).expect(200)).body.items.length).toBeLessThanOrEqual(200);
  });

  it('purge deletes rows older than the cutoff in chunks', async () => {
    const { purgeAppLogs } = await import('../src/modules/logs/worker/logs-purge');
    const ancient = new Date(Date.now() - 400 * 86_400_000);
    const tag = id('purge001');
    for (let i = 0; i < 5; i++) await ds.query("INSERT INTO app_logs (ts, level, source, message, trace_id) VALUES ($1, 'warn', 'api', 'ancient', $2)", [ancient, tag]);
    await ds.query("INSERT INTO app_logs (ts, level, source, message, trace_id) VALUES (now(), 'warn', 'api', 'fresh', $1)", [tag]);
    const res = await purgeAppLogs(ds, new Date(Date.now() - 365 * 86_400_000), 2);
    expect(res.deleted).toBeGreaterThanOrEqual(5);
    expect(res.chunks).toBeGreaterThanOrEqual(3);
    const left = await q('SELECT message FROM app_logs WHERE trace_id = $1', [tag]);
    expect(left.map((r) => r.message)).toEqual(['fresh']);
  });
  it('support report purge clears old terminal reports in chunks, keeps metadata, and is idempotent', async () => {
    const { purgeSupportReports, REPORT_PURGED_PLACEHOLDER } = await import('../src/modules/logs/worker/logs-purge');
    const old = new Date(Date.now() - 400 * 86_400_000);
    const cutoff = new Date(Date.now() - 365 * 86_400_000);
    const tag = id('rep');
    const ins = async (status: string, createdAt: Date, n: number) => {
      const ids: string[] = [];
      for (let i = 0; i < n; i++) {
        const r = (await ds.query(
          `INSERT INTO support_reports (organization_id, user_id, title, description, route, trace_id, status, issue_number, issue_url, summary, client_events, server_trace, marker_nonce, desc_hash, created_at)
           VALUES (1, 1, 'T', 'secret text', '/x', $1, $2, 7, 'https://github.com/o/r/issues/7', '{"a":1}', '[1]', '[2]', 'n0n0n0n0n0n0n0n0', $3, $4) RETURNING id`,
          [tag, status, `${tag}${status}${i}`.padEnd(64, '0').slice(0, 64), createdAt])) as { id: string }[];
        ids.push(String(r[0].id));
      }
      return ids;
    };
    const oldDone = [...(await ins('created', old, 2)), ...(await ins('failed', old, 2))];
    const oldOpen = [...(await ins('pending', old, 1)), ...(await ins('queued', old, 1)), ...(await ins('creating', old, 1))];
    const recent = await ins('created', new Date(), 1);
    const res = await purgeSupportReports(ds, cutoff, 2);
    expect(res.cleared).toBeGreaterThanOrEqual(4);
    expect(res.chunks).toBeGreaterThanOrEqual(2);
    const get = (ids: string[]) => q(`SELECT * FROM support_reports WHERE id = ANY($1::bigint[])`, [ids]);
    for (const r of await get(oldDone)) {
      expect([r.client_events, r.server_trace, r.summary]).toEqual([null, null, null]);
      expect(r.description).toBe(REPORT_PURGED_PLACEHOLDER);
      expect(r).toMatchObject({ issue_number: 7, issue_url: 'https://github.com/o/r/issues/7', trace_id: tag, title: 'T', user_id: '1' });
    }
    for (const r of [...(await get(oldOpen)), ...(await get(recent))]) {
      expect(r.description).toBe('secret text');
      expect(r.client_events).toBe('[1]');
      expect(r.server_trace).toBe('[2]');
    }
    expect((await purgeSupportReports(ds, cutoff, 2)).cleared).toBe(0);
    await ds.query('DELETE FROM support_reports WHERE trace_id = $1', [tag]);
  });
});
