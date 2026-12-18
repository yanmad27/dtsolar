import 'reflect-metadata';
import { Logger, type INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import Redis from 'ioredis';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module';
import { setupApp } from '../src/app.setup';
import { loadEnv, readEnv } from '../src/config/env';
import { redisOptions } from '../src/config/redis';
import { BrowserTelemetryPermission1798300000000 } from '../src/database/migrations/1798300000000-BrowserTelemetryPermission';
import { bearer, loginToken, purgeOwnQueueKeys } from './helpers';

loadEnv();
// LOG_LEVEL: jest defaults it to `error`, which drops warn/access lines before the persistence hook; the no-DB assertion needs them to flow.
const KEYS = ['LOG_LEVEL', 'BROWSER_TELEMETRY_ENABLED', 'BROWSER_TELEMETRY_USER_PER_MIN', 'BROWSER_TELEMETRY_GLOBAL_PER_MIN', 'BROWSER_TELEMETRY_USER_REQ_PER_MIN', 'BROWSER_TELEMETRY_ORG_PER_DAY'];
const saved = Object.fromEntries(KEYS.map((k) => [k, process.env[k]]));
const BASE_PREFIX = process.env.QUEUE_PREFIX!;
const prefixes: string[] = [];
const URL = '/api/v1/telemetry/browser';
const ev = (over: object = {}) => ({ kind: 'js_error', ts: new Date().toISOString(), name: 'TypeError', message: 'boom', ...over });

async function boot(env: Record<string, string | undefined> = {}): Promise<INestApplication> {
  for (const k of KEYS) { if (env[k] === undefined) delete process.env[k]; else process.env[k] = env[k]; }
  process.env.LOG_LEVEL = 'log';
  const prefix = `${BASE_PREFIX}-b${prefixes.length}`;
  prefixes.push(prefix);
  process.env.QUEUE_PREFIX = prefix;
  const app = (await Test.createTestingModule({ imports: [AppModule] }).compile()).createNestApplication();
  setupApp(app);
  await app.init();
  await app.listen(0, '127.0.0.1');
  return app;
}
const post = (app: INestApplication, token: string | undefined, body: unknown) => {
  const r = request(app.getHttpServer()).post(URL);
  return (token ? r.set(bearer(token)) : r).send(body as object);
};

let warn: jest.SpyInstance;
beforeEach(() => { warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined); });
afterEach(() => warn.mockRestore());
afterAll(async () => {
  const raw = new Redis(redisOptions(readEnv().redis));
  try { for (const p of prefixes) await purgeOwnQueueKeys(raw, p); } finally { raw.disconnect(); }
  process.env.QUEUE_PREFIX = BASE_PREFIX;
  for (const k of KEYS) { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; }
});

describe('POST /telemetry/browser', () => {
  let app: INestApplication; let admin: string;
  beforeAll(async () => { app = await boot(); admin = await loginToken(app, 'DTSOLAR', 'admin@dtsolar.vn'); });
  afterAll(() => app.close());

  it('401 without a JWT', async () => { await post(app, undefined, { events: [ev()] }).expect(401); });

  it('403 without the permission', async () => {
    const ds = app.get(DataSource);
    const [{ permissions }] = await ds.query(`SELECT permissions FROM roles WHERE code = 'VIEWER' AND organization_id = (SELECT id FROM organizations WHERE code = 'DTSOLAR')`);
    const original = typeof permissions === 'string' ? JSON.parse(permissions) : permissions;
    const stripped = JSON.stringify(original.filter((p: string) => p !== 'browser_telemetry.write'));
    const upd = (v: string) => ds.query(`UPDATE roles SET permissions = $1::jsonb WHERE code = 'VIEWER' AND organization_id = (SELECT id FROM organizations WHERE code = 'DTSOLAR')`, [v]);
    try {
      await upd(stripped);
      const viewer = await loginToken(app, 'DTSOLAR', 'viewer@dtsolar.vn');
      await post(app, viewer, { events: [ev()] }).expect(403);
    } finally { await upd(JSON.stringify(original)); }
  });

  it('204 for a valid batch; body organization/user/session fields are ignored', async () => {
    await post(app, admin, { organizationId: '999', userId: '999', events: [ev({ organizationId: '999', userId: '999', sessionId: 'evil-session-1', count: 2 })] }).expect(204);
    const calls = warn.mock.calls.filter((c) => c[0] === 'browser js_error');
    expect(calls).toHaveLength(1);
    expect(JSON.stringify(calls[0][1])).not.toMatch(/999|evil-session/);
  });

  // The `BrowserTelemetry` context skip itself is covered by the log-buffer unit test only: this e2e stubs Logger.warn, so no such line reaches the buffer here.
  it('never persists telemetry access lines to app_logs, while normal lines still land (positive control)', async () => {
    const ds = app.get(DataSource);
    const rid = (r: { headers: Record<string, unknown> }) => String(r.headers['x-request-id']);
    const telemetryIds = [
      rid(await post(app, admin, { events: [ev({ message: `nodb-${Date.now()}` })] }).expect(204)),
      rid(await post(app, undefined, { events: [] }).expect(401)),
      rid(await post(app, admin, { events: 'nope' }).expect(400)),
    ];
    const controlId = rid(await request(app.getHttpServer()).get('/api/v1/customers').set(bearer(admin)).expect(200));
    // Poll (up to 10 s) for the control row: once it landed the buffer flushed, so an absent telemetry row below is meaningful.
    const deadline = Date.now() + 10_000;
    let landed = 0;
    while (!landed && Date.now() < deadline) {
      landed = (await ds.query('SELECT 1 FROM app_logs WHERE trace_id = $1', [controlId])).length;
      if (!landed) await new Promise((r) => setTimeout(r, 250));
    }
    expect(landed).toBeGreaterThan(0);
    const rows = await ds.query('SELECT path, status FROM app_logs WHERE trace_id = ANY($1::text[])', [telemetryIds]);
    expect(rows).toEqual([]);
  });

  it('a path-case variant gets the same 32 KB limit (413)', async () => {
    await request(app.getHttpServer()).post('/API/V1/TELEMETRY/BROWSER').set(bearer(admin)).send({ events: [], pad: 'y'.repeat(33 * 1024) }).expect(413);
  });

  it('plants: secrets in message and frames never reach the log fields', async () => {
    await post(app, admin, { events: [ev({ message: 'password=hunter2 Bearer abc.def.ghi token=tok123456 deadbeefdeadbeefdeadbeefdeadbeef', frames: ['at x (https://h.example/a.js?access_token=SEKRET#frag:1:1)'] })] }).expect(204);
    const dump = JSON.stringify(warn.mock.calls);
    for (const s of ['hunter2', 'abc.def.ghi', 'tok123456', 'deadbeefdeadbeefdeadbeefdeadbeef', 'SEKRET']) expect(dump).not.toContain(s);
  });

  it('400 for >50 events, bad ids, all-zero ids', async () => {
    await post(app, admin, { events: Array.from({ length: 51 }, () => ev()) }).expect(400);
    await post(app, admin, { events: [ev({ traceId: '0'.repeat(32) })] }).expect(400);
    await post(app, admin, { events: [ev({ spanId: 'XYZ' })] }).expect(400);
    await post(app, admin, { events: [ev({ message: 'x'.repeat(501) })] }).expect(400);
  });

  it('413 for a body over 32 KB (exact-path limit)', async () => {
    await post(app, admin, { events: [ev({ message: 'x'.repeat(400) })], pad: 'y'.repeat(33 * 1024) }).expect(413);
  });

  it('migration: down removes, up restores, up twice is idempotent', async () => {
    const ds = app.get(DataSource);
    const count = async () => Number((await ds.query(`SELECT count(*)::int AS n FROM roles WHERE permissions @> '["browser_telemetry.write"]'::jsonb`))[0].n);
    const total = Number((await ds.query('SELECT count(*)::int AS n FROM roles'))[0].n);
    const qr = ds.createQueryRunner();
    try {
      const m = new BrowserTelemetryPermission1798300000000();
      expect(await count()).toBe(total);
      await m.down(qr); expect(await count()).toBe(0);
      await m.down(qr); expect(await count()).toBe(0);
      await m.up(qr); expect(await count()).toBe(total);
      await m.up(qr); expect(await count()).toBe(total);
    } finally { await new BrowserTelemetryPermission1798300000000().up(qr); await qr.release(); }
  });
});

describe('POST /telemetry/browser limits and kill switch', () => {
  it('request limit: empty batches and 400s are not free', async () => {
    const app = await boot({ BROWSER_TELEMETRY_USER_REQ_PER_MIN: '3' });
    try {
      const t = await loginToken(app, 'DTSOLAR', 'admin@dtsolar.vn');
      await post(app, t, { events: [] }).expect(204);
      await post(app, t, { events: [] }).expect(204);
      await post(app, t, { events: 'nope' }).expect(400);
      await post(app, t, { events: [] }).expect(429);
    } finally { await app.close(); }
  });
  it('org per-day cap gives 429', async () => {
    const app = await boot({ BROWSER_TELEMETRY_ORG_PER_DAY: '2' });
    try {
      const t = await loginToken(app, 'DTSOLAR', 'admin@dtsolar.vn');
      await post(app, t, { events: [ev(), ev()] }).expect(204);
      await post(app, t, { events: [ev()] }).expect(429);
    } finally { await app.close(); }
  });
  it('per-user 429 counted in events', async () => {
    const app = await boot({ BROWSER_TELEMETRY_USER_PER_MIN: '3' });
    try {
      const t = await loginToken(app, 'DTSOLAR', 'admin@dtsolar.vn');
      await post(app, t, { events: [ev(), ev(), ev()] }).expect(204);
      const r = await post(app, t, { events: [ev()] }).expect(429);
      expect(r.body.statusCode).toBe(429);
    } finally { await app.close(); }
  });
  it('global per-minute 429 across users', async () => {
    const app = await boot({ BROWSER_TELEMETRY_GLOBAL_PER_MIN: '2' });
    try {
      const a = await loginToken(app, 'DTSOLAR', 'admin@dtsolar.vn');
      const b = await loginToken(app, 'DEMO2', 'admin@demo2.vn');
      await post(app, a, { events: [ev(), ev()] }).expect(204);
      await post(app, b, { events: [ev()] }).expect(429);
    } finally { await app.close(); }
  });
  it('kill switch: 204 and no side effects', async () => {
    const app = await boot({ BROWSER_TELEMETRY_ENABLED: 'false', BROWSER_TELEMETRY_USER_PER_MIN: '1' });
    try {
      const t = await loginToken(app, 'DTSOLAR', 'admin@dtsolar.vn');
      for (let i = 0; i < 3; i++) await post(app, t, { events: [ev(), ev()] }).expect(204);
      expect(warn.mock.calls.filter((c) => c[0] === 'browser js_error')).toHaveLength(0);
    } finally { await app.close(); }
  });
});
