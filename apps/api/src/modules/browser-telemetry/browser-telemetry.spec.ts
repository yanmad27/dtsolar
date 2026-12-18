import 'reflect-metadata';
import { HttpException, Logger } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { InMemorySpanExporter, SimpleSpanProcessor, TracerProvider } from '@opentelemetry/sdk-trace';
import { SanitizeAttributes } from '../../observability/bootstrap';
import { readEnv, type AppEnv } from '../../config/env';
import { runWithContext } from '../../core/request-context';
import { BrowserTelemetryBatchDto } from './browser-telemetry.dto';
import { BrowserTelemetryLimiter } from './browser-telemetry-limiter';
import { BrowserTelemetryService } from './browser-telemetry.service';

const exporter = new InMemorySpanExporter();
const provider = new TracerProvider({ spanProcessors: [new SanitizeAttributes(), new SimpleSpanProcessor({ exporter })] });
let enabledTracer = true;
jest.mock('../../observability/browser-tracer', () => ({ browserTracer: () => (enabledTracer ? provider.getTracer('t') : undefined) }));

const TRACE = '0af7651916cd43dd8448eb211c80319c';
const SPAN = 'b7ad6b7169203331';
const NOW = Date.parse('2026-12-18T10:00:00Z');
const iso = (offsetMs = 0) => new Date(NOW + offsetMs).toISOString();

const baseEnv = { JWT_SECRET: 'x'.repeat(40), DB_HOST: 'h', DB_NAME: 'd', DB_USER: 'u', DB_PASSWORD: 'p', REDIS_HOST: 'r' } as NodeJS.ProcessEnv;
const envWith = (over: Partial<AppEnv['browserTelemetry']> = {}): AppEnv => { const e = readEnv(baseEnv); return { ...e, browserTelemetry: { ...e.browserTelemetry, ...over } }; };
const makeStorage = (hits: (key: string) => number) => ({ increment: jest.fn(async (key: string) => ({ totalHits: hits(key), timeToExpire: 1, isBlocked: false, timeToBlockExpire: 0 })) });
const make = (over: Partial<AppEnv['browserTelemetry']> = {}, hits: (k: string) => number = () => 1) => {
  const env = envWith(over);
  const storage = makeStorage(hits);
  const svc = new BrowserTelemetryService(env, new BrowserTelemetryLimiter(env, storage as never));
  return { svc, storage, env };
};
const batch = (events: object[]) => events as unknown as BrowserTelemetryBatchDto['events'];
const ingest = async (svc: BrowserTelemetryService, events: object[]) => {
  try {
    await runWithContext({ organizationId: '7', userId: '9', sessionId: 'sess-abcdef12' }, () => svc.ingest('7', '9', { events: batch(events) }, NOW, () => 0));
  } finally { await new Promise((r) => setImmediate(r)); }
};

let warn: jest.SpyInstance;
beforeEach(() => { exporter.reset(); enabledTracer = true; warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined); });
afterEach(() => warn.mockRestore());

describe('BrowserTelemetryService', () => {
  it('emits a js_error span (service-agnostic tracer), parented by the browser ids, with context attributes and a redacted message', async () => {
    const { svc } = make();
    await ingest(svc, [{ kind: 'js_error', ts: iso(), traceId: TRACE, spanId: SPAN, name: 'TypeError', message: 'bad token=abc123def password=hunter2 Authorization: Bearer eyJhbGciOi.abc.def deadbeefdeadbeefdeadbeefdeadbeef', frames: ['at f (https://app.example.com/a.js?token=SECRETVALUE#x:1:2)'], route: '/sites/[siteId]/monitoring?x=1', count: 3 }]);
    const [s] = exporter.getFinishedSpans();
    expect(s.name).toBe('browser.js_error');
    expect(s.spanContext().traceId).toBe(TRACE);
    expect(s.parentSpanContext?.spanId).toBe(SPAN);
    expect(s.attributes).toMatchObject({ 'organization.id': '7', 'user.id': '9', 'session.id': 'sess-abcdef12', 'browser.route': '/sites/[siteId]/monitoring' });
    const dump = JSON.stringify(s.attributes) + JSON.stringify(warn.mock.calls);
    for (const secret of ['abc123def', 'hunter2', 'eyJhbGciOi', 'deadbeefdeadbeefdeadbeefdeadbeef', 'SECRETVALUE']) expect(dump).not.toContain(secret);
    const [msg, fields] = warn.mock.calls[0];
    expect(msg).toBe('browser js_error');
    expect(fields).toMatchObject({ traceId: TRACE, kind: 'js_error', count: 3 });
  });

  it('fetch_error: link to the POST span is optional, request id and path template recorded, query stripped', async () => {
    const { svc } = make();
    await ingest(svc, [{ kind: 'fetch_error', ts: iso(), method: 'get', path: '/api/v1/sites/:id?token=zzz', status: 502, durationMs: 120, requestId: 'req-12345678', traceId: TRACE, spanId: SPAN }]);
    const [s] = exporter.getFinishedSpans();
    expect(s.attributes).toMatchObject({ 'browser.request.id': 'req-12345678', 'browser.api.path': '/api/v1/sites/:id', 'http.request.method': 'GET', 'http.response.status_code': 502 });
    expect(s.endTime[0] * 1e3 + s.endTime[1] / 1e6 - (s.startTime[0] * 1e3 + s.startTime[1] / 1e6)).toBeCloseTo(120, 0);
  });

  it('page_load makes a span and no log line; sampled out at 0%', async () => {
    const a = make();
    await ingest(a.svc, [{ kind: 'page_load', ts: iso(), route: '/dashboard', loadMs: 800 }]);
    expect(exporter.getFinishedSpans()).toHaveLength(1);
    expect(warn).not.toHaveBeenCalled();
    exporter.reset();
    const b = make({ pageLoadSamplePercent: 0 });
    await ingest(b.svc, [{ kind: 'page_load', ts: iso(), route: '/dashboard' }]);
    expect(exporter.getFinishedSpans()).toHaveLength(0);
  });

  it('clamps ts to ±10 min', () => {
    const { svc } = make();
    expect(svc.clampTs(iso(3_600_000), NOW)).toBe(NOW + 600_000);
    expect(svc.clampTs(iso(-3_600_000), NOW)).toBe(NOW - 600_000);
    expect(svc.clampTs(iso(5_000), NOW)).toBe(NOW + 5_000);
  });

  it('kill switch: no counters, no spans, no logs', async () => {
    const { svc, storage } = make({ enabled: false });
    await ingest(svc, [{ kind: 'js_error', ts: iso(), name: 'E', message: 'm' }]);
    expect(storage.increment).not.toHaveBeenCalled();
    expect(exporter.getFinishedSpans()).toHaveLength(0);
    expect(warn).not.toHaveBeenCalled();
  });

  it('observability off (no tracer): logs only, never throws', async () => {
    enabledTracer = false;
    const { svc } = make();
    await expect(ingest(svc, [{ kind: 'js_error', ts: iso(), name: 'E', message: 'm' }])).resolves.toBeUndefined();
    expect(warn).toHaveBeenCalledTimes(1);
  });
});

describe('BrowserTelemetryLimiter', () => {
  it('429 when the user budget is exceeded, counted in events', async () => {
    const { svc, storage } = make({ perUserPerMinute: 5 }, () => 6);
    await expect(ingest(svc, [{ kind: 'js_error', ts: iso(), name: 'E', message: 'm' }])).rejects.toMatchObject({ status: 429 });
    expect(storage.increment).toHaveBeenCalledTimes(1);
    expect(storage.increment.mock.calls[0]).toEqual([expect.stringContaining('u:7:9'), 60_000, 5, 0, 'browser-telemetry', 1]);
  });
  it('429 on the global per-minute and per-day budgets, user over-limit never reaches global', async () => {
    const g = make({ globalPerMinute: 10 }, (k) => (k === 'g:min' ? 11 : 1));
    await expect(ingest(g.svc, [{ kind: 'js_error', ts: iso(), name: 'E', message: 'm' }])).rejects.toBeInstanceOf(HttpException);
    const d = make({ globalPerDay: 10 }, (k) => (k === 'g:day' ? 11 : 1));
    await expect(ingest(d.svc, [{ kind: 'js_error', ts: iso(), name: 'E', message: 'm' }])).rejects.toMatchObject({ status: 429 });
    const u = make({}, (k) => (k.startsWith('u:') ? 99999 : 1));
    await expect(ingest(u.svc, [{ kind: 'js_error', ts: iso(), name: 'E', message: 'm' }])).rejects.toMatchObject({ status: 429 });
    expect(u.storage.increment.mock.calls.map((c) => c[0] as string)).toEqual([expect.stringMatching(/^u:/)]);
  });
  it('Redis down (totalHits 0): in-process token bucket still limits', async () => {
    const { svc } = make({ perUserPerMinute: 3 }, () => 0);
    const ev = { kind: 'js_error', ts: iso(), name: 'E', message: 'm' };
    await ingest(svc, [ev, ev, ev]);
    await expect(ingest(svc, [ev])).rejects.toMatchObject({ status: 429 });
  });
});

describe('BrowserTelemetryBatchDto', () => {
  const check = async (body: unknown) => validate(plainToInstance(BrowserTelemetryBatchDto, body), { whitelist: true, forbidUnknownValues: true });
  const ok = { kind: 'js_error', ts: iso(), name: 'E', message: 'm' };
  it('accepts a valid batch', async () => expect(await check({ events: [ok, { kind: 'page_load', ts: iso(), route: '/x' }, { kind: 'fetch_error', ts: iso(), method: 'GET', path: '/api/v1/x' }] })).toHaveLength(0));
  it('rejects > 50 events', async () => expect((await check({ events: Array.from({ length: 51 }, () => ok) })).length).toBeGreaterThan(0));
  it.each([
    ['unknown kind', { ...ok, kind: 'nope' }],
    ['all-zero traceId', { ...ok, traceId: '0'.repeat(32) }],
    ['all-zero spanId', { ...ok, spanId: '0'.repeat(16) }],
    ['uppercase traceId', { ...ok, traceId: TRACE.toUpperCase() }],
    ['message > 500', { ...ok, message: 'x'.repeat(501) }],
    ['6 frames', { ...ok, frames: Array(6).fill('f') }],
    ['frame > 200', { ...ok, frames: ['x'.repeat(201)] }],
    ['bad ts', { ...ok, ts: 'yesterday' }],
    ['fetch_error without path', { kind: 'fetch_error', ts: iso(), method: 'GET' }],
  ])('rejects %s', async (_n, ev) => expect((await check({ events: [ev] })).length).toBeGreaterThan(0));
});
