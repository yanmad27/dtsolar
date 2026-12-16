import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { Queue } from 'bullmq';
import Redis from 'ioredis';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { runSeed } from '../src/database/seeds/seed';
import { APP_ENV } from '../src/config/config.module';
import { loadEnv, readEnv, type AppEnv } from '../src/config/env';
import { redisOptions } from '../src/config/redis';
import { logBuffer } from '../src/modules/logs/log-buffer';
import { GithubClient } from '../src/modules/support/reports/github.client';
import { SupportIssueService } from '../src/modules/support/reports/support-issue.service';
import { tokenFingerprint } from '../src/modules/support/reports/support-reports.service';
import { SupportProcessor } from '../src/modules/support/reports/support.processor';
import { JOB_CREATE_ISSUE, SupportQueue } from '../src/modules/support/reports/support.queue';
import { bearer, loginToken, purgeOwnQueueKeys } from './helpers';
import { FakeGithub } from './support-reports.fake-github';

loadEnv();
process.env.LOG_LEVEL = 'log';
process.env.LOG_FORMAT = 'json';

const TOKEN = `ghp_${'Zq8'.repeat(12)}`;
const TOKEN2 = `ghp_${'Wk3'.repeat(12)}`;
const D = 'H2TEST'; // every report of this file starts with this, so cleanup is exact
const rnd = () => Math.random().toString(36).slice(2, 10);

let app: INestApplication;
let ds: DataSource;
let env: AppEnv;
let gh: GithubClient;
let issues: SupportIssueService;
let processor: SupportProcessor;
let queue: SupportQueue;
const fake = new FakeGithub();
let tokA: string; let tokB: string; let tokOwner: string; let tokManager: string; let tokOther: string;

const waitFor = async <T>(fn: () => Promise<T | undefined | false>, ms = 15000): Promise<T> => {
  const end = Date.now() + ms;
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > end) throw new Error('waitFor timed out');
    await new Promise((r) => setTimeout(r, 100));
  }
};
const row = async (id: string) => (await ds.query('SELECT * FROM support_reports WHERE id = $1', [id]))[0];
const orgOf = async (id: string) => String((await row(id)).organization_id);
const runJob = async (id: string, attemptsMade = 0) =>
  processor.run({ id: `t-${id}-${attemptsMade}`, name: JOB_CREATE_ISSUE, data: { reportId: id, organizationId: await orgOf(id) }, attemptsMade, opts: { attempts: 5 } } as never);
const post = (token: string, body: Record<string, unknown>, headers: Record<string, string> = {}) =>
  request(app.getHttpServer()).post('/api/v1/support/reports').set(bearer(token)).set(headers).send({ route: '/dashboard', includeDiagnostics: true, ...body });
const report = async (token: string, body: Record<string, unknown> = {}, headers: Record<string, string> = {}): Promise<string> =>
  (await post(token, { description: `${D} ${rnd()} nút lưu không hoạt động`, ...body }, headers).expect(202)).body.id as string;
const setToken = (t: string | undefined) => { env.support.githubToken = t; };
const allRendered = () => [...fake.issues.map((i) => i.title + '\n' + i.body), ...fake.comments.map((c) => c.body)].join('\n=====\n');
const outsideFences = (md: string) => md.replace(/^(`{3,})[^\n]*\n[\s\S]*?\n\1\s*$/gm, '');
const insertLog = (r: Record<string, unknown>) => ds.query(
  'INSERT INTO app_logs (ts, level, source, context, message, trace_id, session_id, organization_id, user_id, method, path, status, duration_ms, stack, fields) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)',
  [new Date(), r.level ?? 'warn', 'api', r.context ?? 'Http', r.message, r.traceId ?? null, r.sessionId ?? null, r.org ?? null, r.user ?? null, r.method ?? 'GET', r.path ?? '/x', r.status ?? 500, r.duration ?? 5, r.stack ?? null, r.fields ? JSON.stringify(r.fields) : null]);

const PREFIX = process.env.QUEUE_PREFIX!;
beforeAll(async () => {
  await fake.start();
  const base = readEnv();
  env = { ...base, support: { ...base.support, githubApiUrl: fake.url, githubToken: undefined, reportsPerUserDay: 100000, reportsPerOrgDay: 100000, githubIssuesGlobalDay: 100000, demoReportsPerOrgDay: 100000, reportLabels: ['bug', 'from-app'] } };
  const { AppModule } = await import('../src/app.module');
  const { setupApp } = await import('../src/app.setup');
  const { SupportWorkerModule } = await import('../src/modules/support/reports/support-worker.module');
  app = (await Test.createTestingModule({ imports: [AppModule, SupportWorkerModule] }).overrideProvider(APP_ENV).useValue(env).compile()).createNestApplication();
  setupApp(app);
  await app.init();
  await app.listen(0, '127.0.0.1');
  ds = app.get(DataSource);
  await runSeed(ds);
  gh = app.get(GithubClient, { strict: false });
  gh.writeGapMs = 0;
  issues = app.get(SupportIssueService, { strict: false });
  processor = app.get(SupportProcessor, { strict: false });
  queue = app.get(SupportQueue, { strict: false });
  await ds.query("DELETE FROM support_reports WHERE description LIKE 'H2TEST%'");
  tokA = await loginToken(app, 'DTSOLAR', 'tech@dtsolar.vn');
  tokB = await loginToken(app, 'DTSOLAR', 'viewer@dtsolar.vn');
  tokOwner = await loginToken(app, 'DTSOLAR', 'admin@dtsolar.vn');
  tokManager = await loginToken(app, 'DTSOLAR', 'manager@dtsolar.vn');
  tokOther = await loginToken(app, 'DEMO2', 'admin@demo2.vn');
});
afterAll(async () => {
  await ds?.query("DELETE FROM support_reports WHERE description LIKE 'H2TEST%'");
  await ds?.query("DELETE FROM app_logs WHERE message LIKE 'H2TEST%'");
  await app?.close();
  await fake.stop();
  const raw = new Redis(redisOptions(readEnv().redis));
  try { await purgeOwnQueueKeys(raw, PREFIX); } finally { raw.disconnect(); }
});
beforeEach(() => { fake.reset(); setToken(undefined); gh.writeGapMs = 0; Object.assign(env.support, { reportsPerUserDay: 100000, reportsPerOrgDay: 100000, githubIssuesGlobalDay: 100000, demoReportsPerOrgDay: 100000 }); });

describe('POST /support/reports', () => {
  it('requires auth and validates', async () => {
    await request(app.getHttpServer()).post('/api/v1/support/reports').send({ description: 'x'.repeat(20), route: '/', includeDiagnostics: false }).expect(401);
    await post(tokA, { description: 'short' }).expect(400);
    await post(tokA, { description: 'x'.repeat(4001) }).expect(400);
    await post(tokA, { description: `${D} valid text here`, includeDiagnostics: 'yes' }).expect(400);
  });

  it('stores a pending report without a token; organization/user from the JWT; session from the header, not the body', async () => {
    const sess = `sess-${rnd()}-aaaa`;
    const r = await post(tokA, { description: `${D} ${rnd()} body-session`, sessionId: 'evil-body-session' }, { 'X-Session-Id': sess, 'X-Request-Id': `req-${rnd()}-post` }).expect(202);
    expect(r.body).toMatchObject({ status: 'pending', issueNumber: null, issueUrl: null, statusNote: 'Chờ cấu hình GitHub' });
    const db = await row(r.body.id);
    expect(db.session_id).toBe(sess);
    expect(db.trace_id).toMatch(/^req-.*-post$/);
    expect(String(db.organization_id)).toBe('1');
    expect(db.attempts).toBe(0);
    expect(db.marker_nonce).toMatch(/^[0-9a-f]{16}$/);
  });

  it('answers a duplicate within 10 minutes with the existing row (200)', async () => {
    const d = `${D} ${rnd()} duplicate`;
    const a = await post(tokA, { description: d }).expect(202);
    const b = await post(tokA, { description: d }).expect(200);
    expect(b.body.id).toBe(a.body.id);
    const c = await post(tokB, { description: d }).expect(202); // other user: not a duplicate
    expect(c.body.id).not.toBe(a.body.id);
  });

  it('includeDiagnostics:false stores no client events and no server trace', async () => {
    const sess = `sess-${rnd()}-bbbb`;
    await insertLog({ message: `${D} own row`, org: 1, user: await userId('tech@dtsolar.vn'), sessionId: sess, level: 'error' });
    const id = await report(tokA, { includeDiagnostics: false, clientEvents: [{ t: 1, type: 'click', target: 'btn' }] }, { 'X-Session-Id': sess });
    const db = await row(id);
    expect(db.client_events).toBeNull();
    expect(db.server_trace).toBeNull();
  });

  it('accepts a ~400 kB body and rejects above 512 kB', async () => {
    const ev = (n: number) => Array.from({ length: 400 }, (_, i) => ({ t: i, type: 'console', level: 'error', msg: 'x'.repeat(n) }));
    await post(tokA, { description: `${D} ${rnd()} big`, clientEvents: ev(1000) }).expect(202);
    await post(tokA, { description: `${D} ${rnd()} huge`, clientEvents: ev(1400) }).expect(413);
  });

  it('enforces the per-user and per-org daily caps (429)', async () => {
    const [{ n: userBase }] = await ds.query('SELECT COUNT(*) n FROM support_reports WHERE organization_id = 1 AND user_id = $1 AND created_at >= (now() AT TIME ZONE \'UTC\')::date', [await userId('viewer@dtsolar.vn')]);
    env.support.reportsPerUserDay = Number(userBase) + 1;
    await post(tokB, { description: `${D} ${rnd()} cap-1` }).expect(202);
    const over = await post(tokB, { description: `${D} ${rnd()} cap-2` }).expect(429);
    expect(over.body.message).toMatch(/quá nhiều/);
    env.support.reportsPerUserDay = 100000;
    const [{ n: orgBase }] = await ds.query('SELECT COUNT(*) n FROM support_reports WHERE organization_id = 1 AND created_at >= (now() AT TIME ZONE \'UTC\')::date');
    env.support.reportsPerOrgDay = Number(orgBase) + 1;
    await post(tokB, { description: `${D} ${rnd()} cap-3` }).expect(202);
    await post(tokA, { description: `${D} ${rnd()} cap-4` }).expect(429);
  });
});

async function userId(email: string): Promise<string> { return String((await ds.query('SELECT id FROM users WHERE email = $1', [email]))[0].id); }

describe('access control and tenancy', () => {
  it('status: own reports only; detail: support_reports:read sees the org, others only their own; cross-tenant 404', async () => {
    const id = await report(tokA);
    await request(app.getHttpServer()).get(`/api/v1/support/reports/${id}/status`).set(bearer(tokA)).expect(200).expect((r) => expect(r.body.id).toBe(id));
    for (const t of [tokB, tokOwner, tokOther]) await request(app.getHttpServer()).get(`/api/v1/support/reports/${id}/status`).set(bearer(t)).expect(404);
    await request(app.getHttpServer()).get(`/api/v1/support/reports/${id}`).set(bearer(tokA)).expect(200);
    await request(app.getHttpServer()).get(`/api/v1/support/reports/${id}`).set(bearer(tokB)).expect(404);
    const asOwner = await request(app.getHttpServer()).get(`/api/v1/support/reports/${id}`).set(bearer(tokOwner)).expect(200);
    expect(asOwner.body.reporter).toMatchObject({ email: 'tech@dtsolar.vn' });
    await request(app.getHttpServer()).get(`/api/v1/support/reports/${id}`).set(bearer(tokManager)).expect(200);
    await request(app.getHttpServer()).get(`/api/v1/support/reports/${id}`).set(bearer(tokOther)).expect(404);
    await request(app.getHttpServer()).get('/api/v1/support/reports/abc').set(bearer(tokOwner)).expect(404);
    await request(app.getHttpServer()).get('/api/v1/support/reports/99999999/status').set(bearer(tokA)).expect(404);
  });

  it('list: OWNER and MANAGER only, own org only, paged', async () => {
    await report(tokA); await report(tokB);
    await request(app.getHttpServer()).get('/api/v1/support/reports').set(bearer(tokA)).expect(403);
    const page = await request(app.getHttpServer()).get('/api/v1/support/reports?limit=1').set(bearer(tokManager)).expect(200);
    expect(page.body.items).toHaveLength(1);
    expect(page.body.nextCursor).toBeTruthy();
    const next = await request(app.getHttpServer()).get(`/api/v1/support/reports?limit=50&cursor=${page.body.nextCursor}`).set(bearer(tokManager)).expect(200);
    expect(next.body.items.every((i: { id: string }) => BigInt(i.id) < BigInt(page.body.nextCursor))).toBe(true);
    const other = await request(app.getHttpServer()).get('/api/v1/support/reports').set(bearer(tokOther)).expect(200);
    expect(other.body.items.every((i: { title: string }) => !i.title.startsWith(D))).toBe(true);
  });
});

describe('server trace isolation', () => {
  it('contains the reporter\'s own rows and limited pre-auth rows, never another user\'s or org\'s', async () => {
    const [uA, uB] = [await userId('tech@dtsolar.vn'), await userId('viewer@dtsolar.vn')];
    const sess = `sess-${rnd()}-iso`;
    await insertLog({ message: `${D} A-own`, org: 1, user: uA, sessionId: sess, level: 'log', status: 200 });
    await insertLog({ message: `${D} B-secret`, org: 1, user: uB, level: 'error' });
    await insertLog({ message: `${D} B-same-session`, org: 1, user: uB, sessionId: sess, level: 'error' });
    await insertLog({ message: `${D} other-org-same-session`, org: 2, user: 5, sessionId: sess, level: 'error' });
    await insertLog({ message: `${D} pre-auth 401`, sessionId: sess, status: 401, stack: 'STACKSECRET', fields: { a: 'FIELDSECRET' }, user: null });
    await insertLog({ message: `${D} pre-auth other session`, sessionId: `sess-${rnd()}-oth`, status: 401 });
    const id = await report(tokA, {}, { 'X-Session-Id': sess });
    const trace = JSON.parse((await row(id)).server_trace) as { message: string; stack: string | null; fields: unknown; userId: string | null }[];
    const msgs = trace.map((t) => t.message);
    expect(msgs).toEqual(expect.arrayContaining([`${D} A-own`, `${D} pre-auth 401`]));
    expect(msgs).not.toContain(`${D} B-secret`);
    expect(msgs).not.toContain(`${D} B-same-session`);
    expect(msgs).not.toContain(`${D} other-org-same-session`);
    expect(msgs).not.toContain(`${D} pre-auth other session`);
    const pre = trace.find((t) => t.message === `${D} pre-auth 401`)!;
    expect(pre.stack).toBeNull(); expect(pre.fields).toBeNull(); expect(pre.userId).toBeNull();
    expect(JSON.stringify(trace)).not.toMatch(/STACKSECRET|FIELDSECRET/);
  });

  it('redacts secrets and PII before storing', async () => {
    const jwt = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.abcdefghijklmnop';
    const sess = `sess-${rnd()}-red`;
    await insertLog({ message: `${D} Authorization: Bearer ${jwt} cookie: sid=abc; mail a.b@example.com`, org: 1, user: await userId('tech@dtsolar.vn'), sessionId: sess, level: 'error' });
    const id = await report(tokA, {
      description: `${D} ${rnd()} token ${TOKEN} and Bearer ${jwt}`,
      clientEvents: [{ t: 1, type: 'console', level: 'error', msg: `password=hunter2 ${TOKEN}` }, { t: 2, type: 'net', method: 'GET', path: '/api/v1/x?access_token=abc123&ok=1', status: 500, ms: 3 }],
    }, { 'X-Session-Id': sess });
    const db = await row(id);
    const stored = JSON.stringify([db.description, db.client_events, db.server_trace]);
    expect(stored).not.toContain(TOKEN);
    expect(stored).not.toMatch(/eyJhbGci|hunter2|abc123|a\.b@example/);
    expect(stored).toContain('[REDACTED]');
  });
});

describe('issue creation (fake GitHub)', () => {
  it('creates the issue through the queue worker with the documented layout and headers', async () => {
    setToken(TOKEN);
    const sess = `sess-${rnd()}-lay`;
    const failId = `req-${rnd()}-fail`;
    await request(app.getHttpServer()).get('/api/v1/customers/999999999').set(bearer(tokA)).set({ 'X-Request-Id': failId, 'X-Session-Id': sess }).expect(404);
    const r = await post(tokA, {
      description: `${D} ${rnd()} Trang khách hàng bị lỗi 404`, title: 'Lỗi khách hàng', userAgent: 'UA/1.0', viewport: { w: 1280, h: 720 },
      clientEvents: [{ t: Date.now(), type: 'route', path: '/customers' }, { t: Date.now(), type: 'net', method: 'GET', path: '/api/v1/customers/999999999', status: 404, ms: 12, traceId: failId }],
    }, { 'X-Session-Id': sess, 'X-Request-Id': `req-${rnd()}-post` }).expect(202);
    expect(r.body.status).toBe('queued');
    await waitFor(async () => (await row(r.body.id)).status === 'created');
    const done = await request(app.getHttpServer()).get(`/api/v1/support/reports/${r.body.id}/status`).set(bearer(tokA)).expect(200);
    expect(done.body).toMatchObject({ status: 'created', issueNumber: fake.issues[0].number });
    expect(done.body.issueUrl).toContain(`/issues/${fake.issues[0].number}`);
    const issue = fake.issues[0];
    const db = await row(r.body.id);
    expect(issue.labels).toEqual(['bug', 'from-app']);
    expect(issue.title).toMatch(/^\[App\] /);
    expect(issue.body.endsWith(`<!-- dt-report:${r.body.id}:${db.marker_nonce} -->`)).toBe(true);
    expect(issue.body).toContain('## Tóm tắt');
    expect(issue.body).toContain('## Bối cảnh');
    expect(issue.body).toContain('## Lỗi nổi bật');
    expect(issue.body).toContain(failId); // the failed request's trace id is listed
    expect(issue.body).not.toMatch(/tech@dtsolar\.vn/);
    expect(issue.body.length).toBeLessThanOrEqual(15000);
    expect(fake.comments.length).toBe(db.comments_total);
    expect(db.comments_posted).toBe(db.comments_total);
    expect(fake.comments.every((c) => c.body.length <= 60000 && c.body.startsWith('<details>'))).toBe(true);
    expect(fake.comments.some((c) => c.body.includes(failId))).toBe(true);
    for (const q of fake.requests) { expect(q.auth).toBe(`Bearer ${TOKEN}`); expect(q.ua).toBe('dtsolar-support'); expect(q.version).toBe('2022-11-28'); expect(q.accept).toBe('application/vnd.github+json'); }
  });

  it('end to end: the issue carries the same traceId as the app_logs rows, and the worker log line carries the original request trace id', async () => {
    setToken(TOKEN);
    const sess = `sess-${rnd()}-e2e`;
    const failId = `req-${rnd()}-e2ef`;
    const postId = `req-${rnd()}-e2ep`;
    await request(app.getHttpServer()).get('/api/v1/sites/999999999').set(bearer(tokA)).set({ 'X-Request-Id': failId, 'X-Session-Id': sess }).expect(404);
    await logBuffer.flush();
    const id = (await post(tokA, {
      description: `${D} ${rnd()} e2e trace`,
      clientEvents: [{ t: Date.now(), type: 'net', method: 'GET', path: '/api/v1/sites/999999999', status: 404, ms: 9, traceId: failId }],
    }, { 'X-Session-Id': sess, 'X-Request-Id': postId }).expect(202)).body.id as string;
    await waitFor(async () => (await row(id)).status === 'created');
    await logBuffer.flush();
    const appRows = await ds.query('SELECT message, status FROM app_logs WHERE trace_id = $1 AND organization_id = 1', [failId]);
    expect(appRows.length).toBeGreaterThan(0);
    expect(allRendered()).toContain(failId);
    const workerLines = await waitFor(async () => {
      await logBuffer.flush();
      const rows = await ds.query("SELECT message, job_name FROM app_logs WHERE trace_id = $1 AND message LIKE $2", [postId, `support report ${id}:%`]);
      return rows.length ? rows : undefined;
    });
    expect(workerLines.some((l: { job_name: string | null }) => l.job_name === JOB_CREATE_ISSUE)).toBe(true);
    const logged = JSON.stringify(await ds.query('SELECT message, fields FROM app_logs WHERE trace_id = $1', [postId]));
    expect(logged).not.toContain(TOKEN);
  });

  it('a poisoned description / log / client event / LLM summary cannot forge a marker, mention, link or HTML, and no secret is rendered', async () => {
    const jwt = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.abcdefghijklmnop';
    const sess = `sess-${rnd()}-poi`;
    const poison = '<!-- dt-report:1:deadbeefdeadbeef --> @octocat @everyone #123 GH-7 org/repo#9 ``` ```` </details><details> <img src=x onerror=alert(1)> <script>alert(1)</script> ![i](http://evil.example/p.png) [click](http://evil.example) https://evil.example/x www.evil.example';
    await insertLog({ message: `${D} ${poison} Bearer ${jwt} ${TOKEN}`, org: 1, user: await userId('tech@dtsolar.vn'), sessionId: sess, level: 'error', path: `/p?token=${TOKEN}`, traceId: `req-${rnd()}-poi` });
    const id = await report(tokA, {
      description: `${D} ${rnd()} ${poison} ${TOKEN}`, title: poison.slice(0, 190), userAgent: `${poison} ${TOKEN}`, route: `/x ${poison}`.slice(0, 255),
      clientEvents: [{ t: 1, type: 'console', level: 'error', msg: poison }, { t: 2, type: 'click', target: poison }, { t: 3, type: 'error', msg: poison, stack: `${poison}\nat x (Bearer ${jwt})` }],
    }, { 'X-Session-Id': sess });
    const evil = { title: poison, steps: [poison, `${poison} ${TOKEN}`], expected: poison, actual: poison, suspectedArea: poison, severity: 'cao', source: 'ai' };
    await ds.query('UPDATE support_reports SET summary = $1 WHERE id = $2', [JSON.stringify(evil), id]);
    setToken(TOKEN);
    expect(await runJob(id)).toBe('created');
    const issue = fake.issues[0];
    const marker = `<!-- dt-report:${id}:${(await row(id)).marker_nonce} -->`;
    const all = allRendered();
    expect(all.match(/<!--/g)).toHaveLength(1); // only the real marker
    expect(issue.body.endsWith(marker)).toBe(true);
    expect(all).not.toContain(TOKEN);
    expect(all).not.toMatch(/Bearer\s+(?!\[REDACTED\])\S/);
    expect(all).not.toMatch(/eyJ[\w-]+\./);
    // no live mention / cross reference anywhere (also inside fences: zero-width space after @ and #)
    expect(all).not.toMatch(/@(?!\u200b)\w/);
    expect(all).not.toMatch(/#(?!\u200b)\d/);
    // outside code fences: no tags other than ours, no links, no images
    const plain = outsideFences([issue.body.replace(marker, ''), ...fake.comments.map((c) => c.body)].join('\n')).replace(/<\/?(details|summary)>/g, '');
    expect(plain).not.toMatch(/</);
    expect(plain).not.toMatch(/:\/\/|www\.|\]\(|!\[/);
    // inside fences: neutralised too (HTML escaped, fence cannot be closed early)
    expect(all).not.toMatch(/<(img|script)/i);
    expect(all).not.toMatch(/<\/details><details>/);
  });

  it('splits long traces at line boundaries into ≤ 60 000-char fenced comments (≤ 12) and notes cut lines', async () => {
    const sess = `sess-${rnd()}-big`;
    const uid = await userId('tech@dtsolar.vn');
    const long = 'y'.repeat(1800);
    for (let i = 0; i < 1800; i++) await ds.query('INSERT INTO app_logs (ts, level, source, context, message, session_id, organization_id, user_id, method, path, status) VALUES (NOW(),$1,$2,$3,$4,$5,$6,$7,$8,$9,$10)', ['error', 'api', 'Http', `${D} line-${i} ${long}`, sess, 1, uid, 'GET', '/big', 500]);
    const id = await report(tokA, {}, { 'X-Session-Id': sess });
    setToken(TOKEN);
    expect(await runJob(id)).toBe('created');
    expect(fake.comments.length).toBeGreaterThan(1);
    expect(fake.comments.length).toBeLessThanOrEqual(12);
    for (const c of fake.comments) {
      expect(c.body.length).toBeLessThanOrEqual(60000);
      expect(c.body).toMatch(/^<details><summary>.*<\/summary>\n\n(_.*_\n\n)?(`{3,})\n[\s\S]*\n\2\n\n<\/details>$/);
      for (const l of c.body.split('\n').filter((x) => x.includes('line-'))) expect(l).toMatch(/H2TEST line-\d+ y+/); // never cut mid-line
    }
    expect(fake.comments.some((c) => c.body.includes('Đã cắt'))).toBe(true);
    expect(fake.issues[0].body.length).toBeLessThanOrEqual(15000);
  });
});

describe('state machine', () => {
  it('no token: stays pending without consuming attempts; created after the token is set (sweeper)', async () => {
    const id = await report(tokA);
    expect(await runJob(id)).toBe('no-token');
    let db = await row(id);
    expect(db).toMatchObject({ status: 'pending', attempts: 0, status_note: 'Chờ cấu hình GitHub' });
    expect(fake.requests).toHaveLength(0);
    expect(await issues.sweep()).toEqual({ enqueued: 0 }); // still no token
    setToken(TOKEN);
    await ds.query('UPDATE support_reports SET created_at = created_at - make_interval(mins => 5) WHERE id = $1', [id]);
    expect((await issues.sweep()).enqueued).toBeGreaterThanOrEqual(1);
    await waitFor(async () => (await row(id)).status === 'created');
    db = await row(id);
    expect(db.attempt_epoch).toBe(1);
    expect(fake.issues).toHaveLength(1);
  });

  it('enqueues with jobId support-report-<id>-<epoch>, attempts 5 and exponential 30 s backoff', async () => {
    const add = jest.spyOn(Queue.prototype, 'add');
    setToken(TOKEN);
    const id = await report(tokA);
    expect(add).toHaveBeenCalledWith(JOB_CREATE_ISSUE, expect.objectContaining({ reportId: id, organizationId: '1' }), expect.objectContaining({ jobId: `support-report-${id}-0`, attempts: 5, backoff: { type: 'exponential', delay: 30000 } }));
    add.mockRestore();
    await waitFor(async () => (await row(id)).status === 'created');
  });

  it('a kept job of an old epoch blocks a re-enqueue with the same id, a bumped epoch does not', async () => {
    setToken(TOKEN);
    const id = await report(tokA);
    await waitFor(async () => (await row(id)).status === 'created');
    await ds.query("UPDATE support_reports SET status = 'pending', issue_number = NULL, issue_url = NULL, comments_posted = 0, attempts = 0, created_at = created_at - make_interval(mins => 5) WHERE id = $1", [id]);
    const run = jest.spyOn(processor, 'run');
    await queue.enqueueCreateIssue('1', id, 0); // same id as the completed job: ignored by BullMQ
    await queue.enqueueCreateIssue('1', id, 7); // sentinel, FIFO behind the duplicate (concurrency 1)
    await waitFor(async () => (await row(id)).status === 'created');
    expect(run.mock.calls.map((c) => String((c[0] as { id: string }).id))).toEqual([`support-report-${id}-7`]); // the epoch-0 duplicate never ran
    run.mockRestore();
    await ds.query("UPDATE support_reports SET status = 'pending', issue_number = NULL, issue_url = NULL, comments_posted = 0, attempts = 0 WHERE id = $1", [id]);
    await issues.sweep();
    await waitFor(async () => (await row(id)).status === 'created');
    expect((await row(id)).attempt_epoch).toBe(1);
  });

  it('5xx on attempt 1 throws; attempt 2 resumes (issue is not created twice, comments continue)', async () => {
    setToken(TOKEN);
    const sess = `sess-${rnd()}-5xx`;
    await insertLog({ message: `${D} e5xx`, org: 1, user: await userId('tech@dtsolar.vn'), sessionId: sess, level: 'error' });
    const id = await report(tokA, { clientEvents: [{ t: 1, type: 'click', target: 'b' }] }, { 'X-Session-Id': sess });
    await waitFor(async () => (await row(id)).status === 'created'); // via the worker; now rerun the scenario by hand on a fresh row
    fake.reset();
    await ds.query("UPDATE support_reports SET status = 'pending', issue_number = NULL, issue_url = NULL, comments_posted = 0, attempts = 0 WHERE id = $1", [id]);
    fake.failNext('POST comment', { status: 502 });
    await expect(runJob(id, 0)).rejects.toThrow();
    let db = await row(id);
    expect(db.issue_number).toBe(fake.issues[0].number);
    expect(db.comments_posted).toBe(0);
    expect(fake.issues).toHaveLength(1);
    expect(await runJob(id, 1)).toBe('created');
    db = await row(id);
    expect(fake.issues).toHaveLength(1); // resumed at the comment step
    expect(db).toMatchObject({ status: 'created' });
    expect(fake.comments.length).toBe(db.comments_total);
    expect(db.comments_total).toBeGreaterThan(1);
    expect(fake.requests.filter((q) => q.method === 'GET' && q.path === '/search/issues')).toHaveLength(0);
  });

  it('the last BullMQ attempt of a 5xx defers the report instead of throwing', async () => {
    setToken(TOKEN);
    const id = await report(tokA, { includeDiagnostics: false });
    await waitFor(async () => (await row(id)).status === 'created');
    await ds.query("UPDATE support_reports SET status = 'pending', issue_number = NULL, issue_url = NULL, comments_posted = 0, attempts = 0 WHERE id = $1", [id]);
    fake.failNext('POST issue', { status: 503 });
    expect(await runJob(id, 4)).toBe('exhausted');
    const db = await row(id);
    expect(db.status).toBe('pending');
    expect(new Date(db.next_attempt_at).getTime()).toBeGreaterThan(Date.now() + 25 * 60_000);
  });

  it('exhausted cycles have their own counter: deferred twice, failed on the third; rate limits and sweeps do not count', async () => {
    setToken(TOKEN);
    const id = await report(tokA, { includeDiagnostics: false });
    await waitFor(async () => (await row(id)).status === 'created');
    const reset = () => ds.query("UPDATE support_reports SET status = 'pending', issue_number = NULL, issue_url = NULL, comments_posted = 0, attempts = 1, exhausted_cycles = 0, attempt_epoch = 0, next_attempt_at = NULL WHERE id = $1", [id]);
    await reset();
    fake.reset(); // the worker's first issue must not be found by the search path
    // two rate-limit releases (epoch bumps) then one exhausted cycle: still pending
    for (let i = 0; i < 2; i++) {
      fake.failNext('POST issue', { status: 429, headers: { 'retry-after': '1' } });
      expect(await runJob(id)).toBe('rate-limited');
      await ds.query('UPDATE support_reports SET attempt_epoch = attempt_epoch + 1 WHERE id = $1', [id]);
    }
    fake.failNext('GET search', { status: 502 }); // fails before any POST
    expect(await runJob(id, 4)).toBe('exhausted');
    expect(await row(id)).toMatchObject({ status: 'pending', exhausted_cycles: 1, attempt_epoch: 2 });
    fake.failNext('GET search', { status: 502 });
    expect(await runJob(id, 4)).toBe('exhausted');
    fake.failNext('GET search', { status: 502 });
    expect(await runJob(id, 4)).toBe('failed');
    expect(await row(id)).toMatchObject({ status: 'failed', exhausted_cycles: 3 });
    // a token change re-enqueues the failed row and resets the counter (3 fresh cycles)
    await ds.query('UPDATE support_reports SET token_fp = $1 WHERE id = $2', [tokenFingerprint(TOKEN), id]);
    setToken(TOKEN2);
    fake.reset();
    await issues.sweep();
    await waitFor(async () => (await row(id)).status === 'created');
    expect(await row(id)).toMatchObject({ exhausted_cycles: 0, attempt_epoch: 3 });
    // a stale/rate-limit sweep of a non-failed row keeps the counter
    await ds.query("UPDATE support_reports SET status = 'pending', issue_number = NULL, issue_url = NULL, comments_posted = 0, exhausted_cycles = 2, next_attempt_at = NULL, created_at = created_at - make_interval(mins => 5) WHERE id = $1", [id]);
    await issues.sweep();
    await waitFor(async () => (await row(id)).status === 'created');
    expect((await row(id)).exhausted_cycles).toBe(2);
  });

  it('429 / secondary rate limit reschedules without throwing', async () => {
    setToken(TOKEN);
    const id = await report(tokA, { includeDiagnostics: false });
    await waitFor(async () => (await row(id)).status === 'created');
    await ds.query("UPDATE support_reports SET status = 'pending', issue_number = NULL, issue_url = NULL, comments_posted = 0, attempts = 0 WHERE id = $1", [id]);
    fake.reset();
    fake.failNext('POST issue', { status: 429, headers: { 'retry-after': '120' } });
    expect(await runJob(id)).toBe('rate-limited');
    let db = await row(id);
    expect(db.status).toBe('pending');
    const at = new Date(db.next_attempt_at).getTime();
    expect(at).toBeGreaterThan(Date.now() + 100_000);
    expect(at).toBeLessThan(Date.now() + 130_000);
    fake.failNext('POST issue', { status: 403, headers: { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': String(Math.floor(Date.now() / 1000) + 300) } });
    expect(await runJob(id)).toBe('rate-limited');
    db = await row(id);
    expect(new Date(db.next_attempt_at).getTime()).toBeGreaterThan(Date.now() + 250_000);
    expect(await issues.sweep()).toEqual({ enqueued: expect.any(Number) });
    expect((await row(id)).status).toBe('pending'); // not due yet: untouched
  });

  it('401 → failed with token fingerprint; swept only after the token changes', async () => {
    setToken(TOKEN);
    const id = await report(tokA, { includeDiagnostics: false });
    await waitFor(async () => (await row(id)).status === 'created');
    await ds.query("UPDATE support_reports SET status = 'pending', issue_number = NULL, issue_url = NULL, comments_posted = 0, attempts = 0 WHERE id = $1", [id]);
    fake.failNext('POST issue', { status: 401 });
    expect(await runJob(id)).toBe('failed');
    const db = await row(id);
    expect(db).toMatchObject({ status: 'failed', token_fp: tokenFingerprint(TOKEN), status_note: 'GitHub từ chối (401)' });
    expect(db.token_fp).not.toBe(TOKEN.slice(0, 8));
    await issues.sweep();
    expect((await row(id)).status).toBe('failed'); // same token: not retried
    setToken(TOKEN2);
    fake.reset();
    await issues.sweep();
    await waitFor(async () => (await row(id)).status === 'created');
    expect(fake.requests.every((q) => q.auth === `Bearer ${TOKEN2}`)).toBe(true);
  });

  it('403 without rate-limit headers, 404 and 410 fail with the token fingerprint; 422 fails without it', async () => {
    setToken(TOKEN);
    for (const [status, fp] of [[403, true], [404, true], [410, true], [422, false]] as const) {
      const id = await report(tokA, { includeDiagnostics: false });
      await waitFor(async () => (await row(id)).status === 'created');
      await ds.query("UPDATE support_reports SET status = 'pending', issue_number = NULL, comments_posted = 0, attempts = 0 WHERE id = $1", [id]);
      fake.failNext('POST issue', { status });
      expect(await runJob(id)).toBe('failed');
      const db = await row(id);
      expect(db.status).toBe('failed');
      expect(db.token_fp).toBe(fp ? tokenFingerprint(TOKEN) : null);
    }
  });

  it('a lost POST response does not create a duplicate (found by marker on the next attempt)', async () => {
    setToken(TOKEN);
    const id = await report(tokA, { includeDiagnostics: false });
    await waitFor(async () => (await row(id)).status === 'created');
    await ds.query("UPDATE support_reports SET status = 'pending', issue_number = NULL, issue_url = NULL, comments_posted = 0, attempts = 0 WHERE id = $1", [id]);
    fake.reset();
    fake.failNext('POST issue', { status: 500, afterCreate: true });
    await expect(runJob(id, 0)).rejects.toThrow();
    expect(fake.issues).toHaveLength(1);
    expect((await row(id)).issue_number).toBeNull();
    expect(await runJob(id, 1)).toBe('created');
    expect(fake.issues).toHaveLength(1);
    expect((await row(id)).issue_number).toBe(fake.issues[0].number);
    expect(new Date((await row(id)).issue_created_at).getTime()).toBe(fake.issues[0].at); // from the found issue's created_at
  });

  it('marker injection: issues of another author, label or marker are never adopted', async () => {
    setToken(TOKEN);
    const id = await report(tokA, { includeDiagnostics: false });
    await waitFor(async () => (await row(id)).status === 'created');
    const nonce = (await row(id)).marker_nonce as string;
    await ds.query("UPDATE support_reports SET status = 'pending', issue_number = NULL, issue_url = NULL, comments_posted = 0, attempts = 1 WHERE id = $1", [id]);
    fake.reset();
    const exact = `<!-- dt-report:${id}:${nonce} -->`;
    const attacker = fake.seedIssue({ login: 'attacker', body: `hi ${exact}` });
    const wrongLabel = fake.seedIssue({ labels: ['question'], body: `hi ${exact}` });
    const otherReportMarker = fake.seedIssue({ body: `mentions dt-report-${id}-${nonce} in prose but carries <!-- dt-report:99999:${nonce} -->` });
    expect(await runJob(id, 1)).toBe('created');
    const mine = fake.issues[fake.issues.length - 1];
    expect(fake.issues).toHaveLength(4); // a NEW issue was created
    expect([attacker.number, wrongLabel.number, otherReportMarker.number]).not.toContain(mine.number);
    expect((await row(id)).issue_number).toBe(mine.number);
  });

  it('serialises GitHub writes ≥ 1 s apart and runs the worker with concurrency 1', async () => {
    expect((processor as unknown as { concurrency: number }).concurrency).toBe(1);
    expect((processor as unknown as { worker: { opts: { concurrency: number } } }).worker.opts.concurrency).toBe(1);
    setToken(TOKEN);
    gh.writeGapMs = 1000;
    const sess = `sess-${rnd()}-gap`;
    await insertLog({ message: `${D} gap`, org: 1, user: await userId('tech@dtsolar.vn'), sessionId: sess, level: 'error' });
    const id = await report(tokA, { clientEvents: [{ t: 1, type: 'click', target: 'x' }] }, { 'X-Session-Id': sess });
    await waitFor(async () => (await row(id)).status === 'created', 30000);
    const w = fake.writes;
    expect(w.length).toBeGreaterThanOrEqual(3);
    for (let i = 1; i < w.length; i++) expect(w[i] - w[i - 1]).toBeGreaterThanOrEqual(950);
  }, 60000);

  it('global and demo-org GitHub caps keep the report pending until the next UTC midnight', async () => {
    const [{ n: globalBase }] = await ds.query('SELECT COUNT(*) n FROM support_reports WHERE issue_number IS NOT NULL AND issue_created_at >= (now() AT TIME ZONE \'UTC\')::date');
    const [{ n: orgBase }] = await ds.query('SELECT COUNT(*) n FROM support_reports WHERE organization_id = 1 AND issue_number IS NOT NULL AND issue_created_at >= (now() AT TIME ZONE \'UTC\')::date');
    const ids = [await report(tokA, { includeDiagnostics: false }), await report(tokA, { includeDiagnostics: false }), await report(tokA, { includeDiagnostics: false })];
    setToken(TOKEN);
    env.support.demoReportsPerOrgDay = Number(orgBase) + 1;
    expect(await runJob(ids[0])).toBe('created');
    expect(await runJob(ids[1])).toBe('cap');
    const capped = await row(ids[1]);
    expect(capped).toMatchObject({ status: 'pending', status_note: 'Chờ hạn mức GitHub', attempts: 0 });
    const midnight = new Date(); midnight.setUTCHours(24, 0, 0, 0);
    expect(new Date(capped.next_attempt_at).getTime()).toBe(midnight.getTime());
    expect(fake.issues).toHaveLength(1);
    env.support.demoReportsPerOrgDay = 0; // store only, never push
    expect(await runJob(ids[2])).toBe('cap');
    env.support.demoReportsPerOrgDay = 100000;
    env.support.githubIssuesGlobalDay = Number(globalBase) + 1; // ids[0] used the one slot
    expect(await runJob(ids[2])).toBe('cap');
    expect(fake.issues).toHaveLength(1);
    // an issue that already exists keeps posting its comments even over the cap
    await ds.query("UPDATE support_reports SET status = 'pending' WHERE id = $1", [ids[0]]);
    expect(await runJob(ids[0])).toBe('created');
    env.support.githubIssuesGlobalDay = 100000;
  });

  it('a stale creating/queued row (15 min) is re-enqueued; the second job resumes without a duplicate issue and a finished one is a noop', async () => {
    setToken(TOKEN);
    const sess = `sess-${rnd()}-stl`;
    await insertLog({ message: `${D} stale`, org: 1, user: await userId('tech@dtsolar.vn'), sessionId: sess, level: 'error' });
    setToken(undefined);
    const id = await report(tokA, { clientEvents: [{ t: 1, type: 'click', target: 'x' }] }, { 'X-Session-Id': sess });
    setToken(TOKEN);
    fake.failNext('POST comment', { status: 502 });
    await expect(runJob(id, 0)).rejects.toThrow();
    expect(fake.issues).toHaveLength(1);
    expect((await row(id)).status).toBe('creating');
    await issues.sweep();
    expect((await row(id)).status).toBe('creating'); // fresh: untouched
    await ds.query("UPDATE support_reports SET updated_at = NOW() - make_interval(mins => 20) WHERE id = $1", [id]);
    expect((await issues.sweep()).enqueued).toBeGreaterThanOrEqual(1);
    await waitFor(async () => (await row(id)).status === 'created');
    expect(fake.issues).toHaveLength(1);
    const db = await row(id);
    expect(fake.comments.length).toBe(db.comments_total);
    expect(await runJob(id, 0)).toBe('noop');
    // queued but its job vanished
    const id2 = await report(tokA, { includeDiagnostics: false });
    await waitFor(async () => (await row(id2)).status === 'created');
    await ds.query("UPDATE support_reports SET status = 'queued', issue_number = NULL, issue_url = NULL, comments_posted = 0, attempts = 0, updated_at = NOW() - make_interval(mins => 20) WHERE id = $1", [id2]);
    const before = fake.issues.length;
    await issues.sweep();
    await waitFor(async () => (await row(id2)).status === 'created');
    expect(fake.issues.length).toBe(before + 1);
  });

  it('a report held since yesterday and released today counts toward today\'s GitHub caps (counted by issue creation time)', async () => {
    const [{ n: base }] = await ds.query('SELECT COUNT(*) n FROM support_reports WHERE issue_number IS NOT NULL AND issue_created_at >= (now() AT TIME ZONE \'UTC\')::date');
    const a = await report(tokA, { includeDiagnostics: false });
    const b = await report(tokA, { includeDiagnostics: false });
    await ds.query('UPDATE support_reports SET created_at = created_at - make_interval(days => 2) WHERE id = $1', [a]);
    setToken(TOKEN);
    env.support.githubIssuesGlobalDay = Number(base) + 1;
    expect(await runJob(a)).toBe('created');
    expect((await row(a)).issue_created_at).not.toBeNull();
    expect(await runJob(b)).toBe('cap');
    env.support.githubIssuesGlobalDay = 100000;
  });
});
