import { context, propagation, trace } from '@opentelemetry/api';
import { AsyncLocalStorageContextManager } from '@opentelemetry/context-async-hooks';
import { W3CTraceContextPropagator } from '@opentelemetry/core';
import { InMemorySpanExporter, SimpleSpanProcessor, TracerProvider } from '@opentelemetry/sdk-trace';
import { readObservabilityEnv } from '../config/env';
import { AppLogger, setLogTraceProvider, type LogRecord } from '../core/logging';
import { runWithContext } from '../core/request-context';
import { createJobPropagator } from './job-propagator';
import { redactUrl, redactUrlAttributes } from './redact';
import { roleOf } from './role';
import { combineHooks, observabilityLogHook, toVictoriaLine, VictoriaLogsSink } from './log-sink';

const OPTS = { victoriaLogsUrl: 'http://127.0.0.1:9', exportTimeoutMs: 200, queueMax: 5, service: 'dtsolar-api' };
const rec = (over: Partial<LogRecord> = {}): LogRecord => ({ ts: '2026-01-01T00:00:00.000Z', level: 'log', msg: 'hello', ...over });

describe('observability config', () => {
  it('is off by default and never throws on bad values', () => {
    expect(readObservabilityEnv({})).toMatchObject({ enabled: false, otlpEndpoint: 'http://127.0.0.1:10428/insert/opentelemetry', victoriaLogsUrl: 'http://127.0.0.1:9428', serviceName: 'dtsolar', exportTimeoutMs: 2000, queueMax: 2048 });
    expect(readObservabilityEnv({ OBSERVABILITY_ENABLED: 'true', VICTORIALOGS_URL: 'ftp://x', OTEL_EXPORTER_OTLP_ENDPOINT: 'not a url', OTEL_EXPORT_TIMEOUT_MS: '-5', OTEL_SERVICE_NAME: 'a b' }))
      .toMatchObject({ enabled: true, victoriaLogsUrl: 'http://127.0.0.1:9428', otlpEndpoint: 'http://127.0.0.1:10428/insert/opentelemetry', exportTimeoutMs: 2000, serviceName: 'dtsolar' });
    expect(readObservabilityEnv({ VICTORIALOGS_URL: 'http://vl:9428/', OTEL_SERVICE_NAME: 'acme' })).toMatchObject({ victoriaLogsUrl: 'http://vl:9428', serviceName: 'acme' });
  });
  it('no log hook and no trace provider exist while observability is off', () => {
    expect(observabilityLogHook()).toBeUndefined();
    expect(combineHooks(undefined, undefined)).toBeUndefined();
    const only = jest.fn();
    expect(combineHooks(only, undefined)).toBe(only);
  });
  it('instrumentation.ts does not load the OTel bootstrap when disabled', () => {
    jest.isolateModules(() => {
      jest.doMock('./bootstrap', () => { throw new Error('bootstrap must not load'); });
      delete process.env.OBSERVABILITY_ENABLED;
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      expect(() => require('../instrumentation')).not.toThrow();
    });
    jest.dontMock('./bootstrap');
  });
});

describe('VictoriaLogs sink', () => {
  it('maps a record to a VictoriaLogs line with trace, request, org and user ids', () => {
    const line = toVictoriaLine(rec({ requestId: 'req-12345678', organizationId: '7', userId: '3', jobName: 'x.y', fields: { path: '/a' } }), 'dtsolar-api', { traceId: 't'.repeat(32), spanId: 's'.repeat(16) });
    expect(line).toMatchObject({ _time: '2026-01-01T00:00:00.000Z', _msg: 'hello', service: 'dtsolar-api', level: 'log', 'request.id': 'req-12345678', traceId: 't'.repeat(32), spanId: 's'.repeat(16), organizationId: '7', userId: '3', jobName: 'x.y', fields: { path: '/a' } });
    expect(toVictoriaLine(rec(), 's')).not.toHaveProperty('traceId');
  });

  it('ships only redacted AppLogger records and posts JSON lines', async () => {
    const sent: Array<{ url: string; body: string }> = [];
    const sink = new VictoriaLogsSink(OPTS, () => ({ traceId: 'a'.repeat(32), spanId: 'b'.repeat(16) }), async (url, init) => { sent.push({ url, body: init.body }); return { ok: true }; });
    const logger = new AppLogger({ format: 'json', level: 'log', sink: () => undefined, onRecord: sink.hook });
    runWithContext({ requestId: 'req-12345678', organizationId: '9', userId: '2' }, () =>
      logger.log('login', { email: 'a@b.vn', password: 'hunter2-secret', authorization: 'Bearer abc.def.ghi', token: 'tok-secret-value' }, 'Auth'));
    await sink.flush();
    expect(sent).toHaveLength(1);
    expect(sent[0].url).toContain('/insert/jsonline?_stream_fields=service&_msg_field=_msg&_time_field=_time');
    expect(sent[0].body).not.toMatch(/hunter2-secret|tok-secret-value|abc\.def\.ghi/);
    expect(JSON.parse(sent[0].body.trim())).toMatchObject({ 'request.id': 'req-12345678', organizationId: '9', userId: '2', traceId: 'a'.repeat(32), spanId: 'b'.repeat(16), context: 'Auth' });
  });

  it('is bounded, never blocks, and drops on an unreachable endpoint', async () => {
    const sink = new VictoriaLogsSink(OPTS, () => undefined, undefined, 3, 60_000); // real fetch to a closed port
    const t0 = Date.now();
    for (let i = 0; i < 50; i++) sink.hook(rec({ msg: `m${i}` }));
    expect(Date.now() - t0).toBeLessThan(100); // hook is synchronous and cheap
    await sink.close();
    expect(sink.dropped).toBeGreaterThan(0);
    await expect(sink.flush()).resolves.toBeUndefined();
  });

  it('drops a batch on a non-2xx answer or an exception, and a throwing trace reader keeps the line', async () => {
    const sink = new VictoriaLogsSink(OPTS, () => { throw new Error('x'); }, async () => ({ ok: false }), 1);
    sink.hook(rec());
    await sink.flush();
    expect(sink.dropped).toBe(1);
  });

  it('combineHooks isolates a throwing hook', () => {
    const b = jest.fn();
    combineHooks(() => { throw new Error('boom'); }, b)!(rec());
    expect(b).toHaveBeenCalledTimes(1);
  });
});

describe('flush, redaction and role helpers', () => {
  it('flushes records that arrive while a batch is in flight (no stranded leftover)', async () => {
    const sent: string[][] = [];
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    let first = true;
    const sink = new VictoriaLogsSink({ ...OPTS, queueMax: 100 }, () => undefined, async (_u, init) => {
      sent.push(init.body.trim().split('\n'));
      if (first) { first = false; await gate; }
      return { ok: true };
    }, 2, 60_000);
    sink.hook(rec({ msg: 'a' })); sink.hook(rec({ msg: 'b' })); // reaches batchSize: flush starts, blocked on the gate
    for (const m of ['c', 'd', 'e', 'f']) sink.hook(rec({ msg: m })); // arrive while in flight
    release();
    await sink.close();
    expect(sent.flat().map((l) => JSON.parse(l)._msg)).toEqual(['a', 'b', 'c', 'd', 'e', 'f']);
  });

  it('redacts query values in url.query and in old-semconv http.target/http.url/url.full', () => {
    const out: Record<string, string> = {};
    redactUrlAttributes({ 'http.target': '/x?token=S3CR3T&a=1', 'http.url': 'http://h/x?code=ABC', 'url.full': 'http://h/y', other: '/z?k=v' }, 'token=S3CR3T&a=1', (k, v) => { out[k] = v; });
    expect(out).toEqual({ 'url.query': 'token=[redacted]&a=[redacted]', 'http.target': '/x?token=[redacted]&a=[redacted]', 'http.url': 'http://h/x?code=[redacted]' });
    expect(JSON.stringify(out)).not.toMatch(/S3CR3T|ABC/);
    expect(redactUrl('/p?x=1#frag')).toBe('/p?x=[redacted]');
    expect(redactUrl('/plain')).toBe('/plain');
  });

  it('detects the worker role from the entry script basename only', () => {
    expect(roleOf('/srv/app/dist/worker.js')).toBe('worker');
    expect(roleOf('/x/src/worker.ts')).toBe('worker');
    expect(roleOf('/srv/worker-tools/dist/main.js')).toBe('api');
    expect(roleOf('/srv/app/dist/main.js')).toBe('api');
    expect(roleOf(undefined)).toBe('api');
  });
});

describe('trace propagation (in-memory SDK)', () => {
  const exporter = new InMemorySpanExporter();
  beforeAll(() => {
    context.setGlobalContextManager(new AsyncLocalStorageContextManager().enable());
    propagation.setGlobalPropagator(new W3CTraceContextPropagator());
    trace.setGlobalTracerProvider(new TracerProvider({ spanProcessors: [new SimpleSpanProcessor({ exporter })] }));
  });
  afterAll(() => { trace.disable(); context.disable(); propagation.disable(); setLogTraceProvider(undefined); });

  it('links the worker job span to the producing span and adds trace ids to JSON log lines', async () => {
    const p = createJobPropagator();
    const lines: string[] = [];
    setLogTraceProvider(() => { const sc = trace.getActiveSpan()?.spanContext(); return sc && { traceId: sc.traceId, spanId: sc.spanId }; });
    const logger = new AppLogger({ format: 'json', level: 'log', sink: (l) => lines.push(l) });
    const tracer = trace.getTracer('t');
    const req = tracer.startSpan('POST /x');
    let carrier: Record<string, string> | undefined;
    context.with(trace.setSpan(context.active(), req), () => { carrier = p.inject(); logger.log('enqueue', 'Q'); });
    req.end();
    expect(carrier?.traceparent).toContain(req.spanContext().traceId);
    await context.with(context.active(), () => p.extract(carrier!, async () => { logger.log('in job', 'W'); }));
    const spans = exporter.getFinishedSpans();
    const job = spans.find((s) => s.name === 'bullmq.job')!;
    expect(job.spanContext().traceId).toBe(req.spanContext().traceId);
    expect(job.parentSpanContext?.spanId).toBe(req.spanContext().spanId);
    expect(JSON.parse(lines[0])).toMatchObject({ traceId: req.spanContext().traceId, spanId: req.spanContext().spanId });
    expect(JSON.parse(lines[1]).traceId).toBe(req.spanContext().traceId);
    expect(JSON.parse(lines[1]).spanId).toBe(job.spanContext().spanId);
  });

  it('creates one job span per attempt: listeners reuse its context instead of adding empty spans', async () => {
    const p = createJobPropagator();
    exporter.reset();
    const carrier = { traceparent: '00-0af7651916cd43dd8448eb211c80319c-b7ad6b7169203331-01' };
    let handlerSpan: string | undefined; let listenerSpan: string | undefined;
    await p.extract(carrier, async () => { handlerSpan = trace.getActiveSpan()?.spanContext().spanId; });
    p.extract(carrier, () => { listenerSpan = trace.getActiveSpan()?.spanContext().spanId; }); // completed listener
    p.extract(carrier, () => undefined); // failed listener
    await Promise.resolve();
    expect(exporter.getFinishedSpans().filter((s) => s.name.startsWith('bullmq.job'))).toHaveLength(1);
    expect(listenerSpan).toBe(handlerSpan);
    // a retry brings a new job object (new carrier) and so a new span
    await p.extract({ ...carrier }, async () => undefined);
    expect(exporter.getFinishedSpans().filter((s) => s.name.startsWith('bullmq.job'))).toHaveLength(2);
  });

  it('marks the job span failed when the handler rejects and still propagates the error', async () => {
    const p = createJobPropagator();
    exporter.reset();
    const carrier = { traceparent: '00-0af7651916cd43dd8448eb211c80319c-b7ad6b7169203331-01' };
    await expect(p.extract(carrier, () => Promise.reject(new Error('nope')))).rejects.toThrow('nope');
    await Promise.resolve();
    expect(exporter.getFinishedSpans()[0].status.code).toBe(2);
  });
});
