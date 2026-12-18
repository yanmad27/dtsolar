import { APP_LOG_LIMITS } from '@dt/shared';
import type { LogRecord } from '../../core/logging';
import { ANON_LIMITS, LOG_BUFFER_MAX, LogBuffer, toRow } from './log-buffer';

const access = (over: Partial<LogRecord> & { path?: string; status?: number } = {}): LogRecord => ({
  ts: new Date().toISOString(), level: 'log', context: 'Http', msg: 'GET /x 200 3ms', requestId: 'req-00000001', organizationId: '5', userId: '7',
  fields: { method: 'GET', path: over.path ?? '/api/v1/sites', status: over.status ?? 200, durationMs: 3 }, ...over,
});

describe('toRow otel trace id (#394)', () => {
  it('stores a valid 32-hex trace id next to the request id and drops anything else', () => {
    const good = 'ab12'.repeat(8);
    expect(toRow(access({ traceId: good }), 'api')).toMatchObject({ traceId: 'req-00000001', otelTraceId: good });
    for (const bad of [undefined, '0'.repeat(32), 'AB12'.repeat(8), 'a'.repeat(33), 'a"b'.repeat(11)]) expect(toRow(access({ traceId: bad }), 'api')?.otelTraceId).toBeNull();
  });
});

describe('toRow browser telemetry (#403)', () => {
  it('never persists BrowserTelemetry lines, at any level', () => {
    for (const level of ['warn', 'error', 'log'] as const) expect(toRow(access({ level, context: 'BrowserTelemetry', fields: { kind: 'js_error' } }), 'api')).toBeNull();
  });
});

describe('toRow telemetry access lines (#403)', () => {
  it('skips access lines of the telemetry POST at any status, case and trailing slash; other paths stay', () => {
    for (const path of ['/api/v1/telemetry/browser', '/API/V1/TELEMETRY/BROWSER', '/api/v1/telemetry/browser/']) {
      for (const status of [204, 400, 401, 429]) expect(toRow(access({ path, status }), 'api')).toBeNull();
    }
    expect(toRow(access({ path: '/api/v1/telemetry/browser-x' }), 'api')).not.toBeNull();
  });
});

describe('toRow persistence rules', () => {
  it('skips health, socket.io and anonymous 2xx access lines; keeps authed access, anonymous 4xx, warn and error', () => {
    expect(toRow(access({ path: '/api/v1/health' }), 'api')).toBeNull();
    expect(toRow(access({ path: '/socket.io/' }), 'api')).toBeNull();
    expect(toRow(access({ organizationId: undefined, userId: undefined }), 'api')).toBeNull();
    expect(toRow(access(), 'api')).toMatchObject({ organizationId: '5', userId: '7', path: '/api/v1/sites', status: 200, source: 'api' });
    expect(toRow(access({ organizationId: '9223372036854775808', userId: '9223372036854775808' }), 'api')).toMatchObject({ organizationId: null, userId: null }); // PG bigint bound (#315)
    expect(toRow(access({ organizationId: undefined, status: 401 }), 'api')).toMatchObject({ organizationId: null, status: 401 });
    expect(toRow({ ts: new Date().toISOString(), level: 'warn', msg: 'w' }, 'worker')).toMatchObject({ level: 'warn', source: 'worker' });
    expect(toRow({ ts: new Date().toISOString(), level: 'debug', msg: 'd', requestId: 'req-00000001' }, 'api')).toBeNull();
  });
  it('truncates every field to APP_LOG_LIMITS and shrinks oversized fields', () => {
    const r = toRow({
      ts: new Date().toISOString(), level: 'error', context: 'c'.repeat(500), msg: 'm'.repeat(9000), requestId: 't'.repeat(200), sessionId: 's'.repeat(200),
      jobName: 'j'.repeat(500), stack: 'k'.repeat(20000), fields: { method: 'M'.repeat(50), path: 'p'.repeat(900), big: 'b'.repeat(20000) },
    }, 'api')!;
    expect(r.context!.length).toBe(APP_LOG_LIMITS.context);
    expect(r.message.length).toBe(APP_LOG_LIMITS.message);
    expect(r.traceId!.length).toBe(APP_LOG_LIMITS.traceId);
    expect(r.sessionId!.length).toBe(APP_LOG_LIMITS.sessionId);
    expect(r.jobName!.length).toBe(APP_LOG_LIMITS.jobName);
    expect(r.stack!.length).toBe(APP_LOG_LIMITS.stack);
    expect(r.method!.length).toBe(APP_LOG_LIMITS.method);
    expect(r.path!.length).toBe(APP_LOG_LIMITS.path);
    expect(Buffer.byteLength(JSON.stringify(r.fields))).toBeLessThanOrEqual(APP_LOG_LIMITS.fields);
  });
});

describe('LogBuffer', () => {
  const warn = (n: number): LogRecord => ({ ts: new Date().toISOString(), level: 'warn', msg: `w${n}`, organizationId: '1' });
  it('batches by size, flushes the rest on demand, and a failing flush neither throws nor loops', async () => {
    const b = new LogBuffer();
    const h = b.hook('api');
    const batches: number[] = [];
    b.start(async (rows) => { batches.push(rows.length); });
    for (let i = 0; i < 450; i++) h(warn(i));
    await b.flush();
    expect(batches.reduce((a, c) => a + c, 0)).toBe(450);
    expect(Math.max(...batches)).toBeLessThanOrEqual(200);
    const bad = new LogBuffer();
    let calls = 0;
    bad.start(async () => { calls++; throw new Error('db down'); });
    bad.hook('api')(warn(1));
    await expect(bad.flush()).resolves.toBeUndefined();
    expect(calls).toBeGreaterThan(0);
    expect(bad.droppedCount).toBe(1);
    await bad.stop(); await b.stop();
  });
  it('is bounded: oldest rows are dropped and counted', () => {
    const b = new LogBuffer();
    const h = b.hook('api');
    for (let i = 0; i < LOG_BUFFER_MAX + 10; i++) h(warn(i));
    expect(b.size).toBe(LOG_BUFFER_MAX);
    expect(b.droppedCount).toBe(10);
  });
  it('caps anonymous rows per bucket so scanners cannot starve job or pre-auth rows', () => {
    const b = new LogBuffer();
    const h = b.hook('api');
    const t = new Date().toISOString();
    for (let i = 0; i < 500; i++) h({ ts: t, level: 'warn', msg: 'scan', context: 'Http', requestId: 'req-00000001', fields: { method: 'GET', path: '/x', status: 401 } });
    for (let i = 0; i < 5; i++) h({ ts: t, level: 'error', msg: 'job failed', jobName: 'j' });
    for (let i = 0; i < 5; i++) h({ ts: t, level: 'warn', msg: 'startup' });
    expect(b.size).toBe(ANON_LIMITS.access + 5 + 5);
  });
  it('stop() writes rows pushed during an in-flight flush', async () => {
    const b = new LogBuffer();
    const h = b.hook('api');
    let written = 0;
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    b.start(async (rows) => { await gate; written += rows.length; });
    h(warn(0));
    const f = b.flush();
    h(warn(1)); h(warn(2));
    release();
    await f;
    h(warn(3));
    await b.stop();
    expect(written).toBe(4);
  });
});
