import 'reflect-metadata';
import { Logger } from '@nestjs/common';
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
/** In-memory twin of the Lua script: all-or-nothing; `down` simulates Redis being unreachable (null). */
const makeStorage = (down = false) => {
  const counters = new Map<string, number>();
  const consumeAll = jest.fn(async (entries: readonly (readonly [string, number, number, number])[]) => {
    if (down) return null;
    for (let i = 0; i < entries.length; i++) if ((counters.get(entries[i][0]) ?? 0) + entries[i][3] > entries[i][2]) return i + 1;
    for (const [k, , , cost] of entries) counters.set(k, (counters.get(k) ?? 0) + cost);
    return 0;
  });
  return { consumeAll, counters };
};
const make = (over: Partial<AppEnv['browserTelemetry']> = {}, down = false) => {
  const env = envWith(over);
  const storage = makeStorage(down);
  const limiter = new BrowserTelemetryLimiter(env, storage as never);
  const svc = new BrowserTelemetryService(env, limiter);
  return { svc, limiter, storage, env };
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

  it('page_load span starts at ts - loadMs and ends at ts', async () => {
    const { svc } = make();
    await ingest(svc, [{ kind: 'page_load', ts: iso(-1000), route: '/a', loadMs: 800 }]);
    const [sp] = exporter.getFinishedSpans();
    const ms = (t: [number, number]) => t[0] * 1e3 + t[1] / 1e6;
    expect(ms(sp.endTime) - ms(sp.startTime)).toBeCloseTo(800, 0);
    expect(ms(sp.endTime)).toBeCloseTo(NOW - 1000, 0);
  });

  it('fetch_error span runs from ts - durationMs to ts; huge durations are clamped', async () => {
    const { svc } = make();
    const ms = (t: [number, number]) => t[0] * 1e3 + t[1] / 1e6;
    await ingest(svc, [{ kind: 'fetch_error', ts: iso(-1000), method: 'GET', path: '/api/v1/x', durationMs: 250 }]);
    const [a] = exporter.getFinishedSpans();
    expect(ms(a.endTime)).toBeCloseTo(NOW - 1000, 0);
    expect(ms(a.endTime) - ms(a.startTime)).toBeCloseTo(250, 0);
    exporter.reset();
    await ingest(svc, [{ kind: 'fetch_error', ts: iso(-1000), method: 'GET', path: '/api/v1/x', durationMs: 3_600_000 }]);
    const [b] = exporter.getFinishedSpans();
    expect(ms(b.endTime) - ms(b.startTime)).toBeLessThanOrEqual(3_600_000);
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
    expect(storage.consumeAll).not.toHaveBeenCalled();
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
  const ev = { kind: 'js_error', ts: iso(), name: 'E', message: 'm' };
  it('429 when the user event budget is exceeded, counted in events', async () => {
    const { svc } = make({ perUserPerMinute: 3 });
    await ingest(svc, [ev, ev, ev]);
    await expect(ingest(svc, [ev])).rejects.toMatchObject({ status: 429 });
  });
  it('an empty batch costs 1 event and eventually gets 429', async () => {
    const { svc } = make({ perUserPerMinute: 3 });
    for (let i = 0; i < 3; i++) await ingest(svc, []);
    await expect(ingest(svc, [])).rejects.toMatchObject({ status: 429 });
  });
  it('page_load is charged after sampling (sampled-out batch costs the minimum 1)', async () => {
    const { svc, storage } = make({ pageLoadSamplePercent: 0 });
    await ingest(svc, [{ kind: 'page_load', ts: iso(), route: '/a' }, { kind: 'page_load', ts: iso(), route: '/b' }]);
    expect(storage.consumeAll.mock.calls[0][0].every((e) => e[3] === 1)).toBe(true);
  });
  it('request budget: 429 after N requests', async () => {
    const { limiter } = make({ perUserRequestsPerMinute: 2 });
    await limiter.consumeRequest('7', '9'); await limiter.consumeRequest('7', '9');
    await expect(limiter.consumeRequest('7', '9')).rejects.toMatchObject({ status: 429 });
    await expect(limiter.consumeRequest('7', '10')).resolves.toBeUndefined();
  });
  it('rejected at org level leaves user and global counters unchanged (atomic)', async () => {
    const { limiter, storage } = make({ perOrgPerMinute: 2 });
    await limiter.consumeEvents('7', '9', 2);
    const before = new Map(storage.counters);
    await expect(limiter.consumeEvents('7', '9', 1)).rejects.toMatchObject({ status: 429 });
    expect(storage.counters).toEqual(before);
  });
  it('org per-day, global per-minute and global per-day budgets give 429', async () => {
    for (const over of [{ perOrgPerDay: 1 }, { globalPerMinute: 1 }, { globalPerDay: 1 }]) {
      const { limiter } = make(over);
      await limiter.consumeEvents('7', '9', 1);
      await expect(limiter.consumeEvents('7', '9', 1)).rejects.toMatchObject({ status: 429 });
    }
  });
  it('Redis down (null): in-process token bucket still limits, all-or-nothing', async () => {
    const { limiter } = make({ perUserPerMinute: 3 }, true);
    await limiter.consumeEvents('7', '9', 3);
    await expect(limiter.consumeEvents('7', '9', 1)).rejects.toMatchObject({ status: 429 });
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
