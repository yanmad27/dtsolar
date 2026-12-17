import { BadRequestException, InternalServerErrorException, Logger } from '@nestjs/common';
import { WsException } from '@nestjs/websockets';
import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-http';
import { lastValueFrom, of, throwError } from 'rxjs';
import { RealtimeGateway } from '../realtime/realtime.gateway';
import { resourceAttributes, SanitizeAttributes, warnOnExportFailure } from './bootstrap';
import { ExceptionSpanInterceptor } from './exception-span.interceptor';
import { context, propagation, SpanKind, SpanStatusCode, trace } from '@opentelemetry/api';
import { AsyncLocalStorageContextManager } from '@opentelemetry/context-async-hooks';
import { W3CTraceContextPropagator } from '@opentelemetry/core';
import { InMemorySpanExporter, SimpleSpanProcessor, TracerProvider } from '@opentelemetry/sdk-trace';
import { readObservabilityEnv } from '../config/env';
import { AppLogger, setLogTraceProvider, type LogRecord } from '../core/logging';
import { currentContext, runWithContext } from '../core/request-context';
import { createJobPropagator } from './job-propagator';
import { redactUrl, redactUrlAttributes } from './redact';
import { roleOf } from './role';
import { DropWarner, combineHooks, observabilityLogHook, toVictoriaLine, VictoriaLogsSink } from './log-sink';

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


describe('socket.io context and logging (#392)', () => {
  const SECRET = 'eyJhbGciOi.SECRETTOKEN.sig';
  const setup = (verify: () => Promise<unknown>) => {
    const lines: string[] = [];
    Logger.overrideLogger(new AppLogger({ format: 'json', level: 'log', sink: (l) => lines.push(l) }) as never);
    let mw: (s: unknown, n: (e?: Error) => void) => Promise<void>;
    let onConn: (s: unknown) => void;
    const ns = { use: (f: typeof mw) => { mw = f; }, on: (_e: string, f: typeof onConn) => { onConn = f; } };
    new RealtimeGateway({ verifyAsync: verify } as never).afterInit(ns as never);
    lines.length = 0;
    return { lines, mw: () => mw, conn: () => onConn };
  };
  afterAll(() => Logger.overrideLogger(false as never));

  it('logs connect, handler context and disconnect with request/org/user; auth failure logs no token', async () => {
    const t = setup(async () => { throw new Error('bad'); });
    const next = jest.fn();
    await t.mw()({ handshake: { auth: { token: SECRET } }, data: {}, join: async () => undefined }, next);
    expect(next).toHaveBeenCalledWith(expect.objectContaining({ message: 'unauthorized' }));
    expect(t.lines).toHaveLength(1);
    expect(t.lines[0]).not.toContain('SECRETTOKEN');
    expect(JSON.parse(t.lines[0])).toMatchObject({ level: 'warn', msg: expect.stringContaining('auth failed') });

    const ok = setup(async () => ({ sub: '3', org: '9', orgCode: 'X', role: 'admin', perms: [], exp: Date.now() / 1000 + 60 }));
    const handlers: Record<string, (r?: string) => void> = {};
    let packetMw: (p: unknown, n: () => void) => void = () => undefined;
    const socket = { id: 'sock-1', handshake: { auth: { token: 'x' } }, data: {} as Record<string, unknown>, join: async () => undefined, disconnect: () => undefined,
      use: (f: typeof packetMw) => { packetMw = f; }, on: (e: string, f: (r?: string) => void) => { handlers[e] = f; } };
    // isAccessTokenPayload is strict about its claims, so seed the verified user as the middleware would.
    socket.data.user = { userId: '3', organizationId: '9', organizationCode: 'X', isDemo: false, role: 'admin', permissions: [] };
    socket.data.expMs = Date.now() + 60_000;
    ok.conn()(socket);
    let seen: unknown;
    packetMw(['evt'], () => { seen = currentContext(); new Logger('Handler').log('in handler'); });
    handlers.disconnect('transport close');
    const recs = ok.lines.map((l) => JSON.parse(l));
    expect(recs.map((r) => r.msg)).toEqual(['socket connected', 'socket event', 'in handler', 'socket disconnected (transport close)']);
    for (const r of recs) expect(r).toMatchObject({ organizationId: '9', userId: '3' });
    expect(recs[2].requestId).toMatch(/^[\w.:-]{8,64}$/);
    expect(seen).toMatchObject({ organizationId: '9', userId: '3' });
    expect(currentContext()).toBeUndefined(); // no context leaks outside the handler
    expect(recs.every((r) => r.fields?.socketId === 'sock-1' || r.context === 'Handler')).toBe(true);
    let second: string | undefined;
    packetMw(['evt2'], () => { second = currentContext()?.requestId; });
    expect(second).toBeDefined();
    expect(second).not.toBe(recs[2].requestId);
  });
});

describe('exception recording and resource (#392)', () => {
  const exporter = new InMemorySpanExporter();
  beforeAll(() => {
    context.setGlobalContextManager(new AsyncLocalStorageContextManager().enable());
    trace.setGlobalTracerProvider(new TracerProvider({ spanProcessors: [new SimpleSpanProcessor({ exporter })] }));
  });
  afterAll(() => { trace.disable(); context.disable(); });
  beforeEach(() => exporter.reset());

  const run = async (err: unknown) => {
    const span = trace.getTracer('t').startSpan('GET /x');
    await context.with(trace.setSpan(context.active(), span), () =>
      expect(lastValueFrom(new ExceptionSpanInterceptor().intercept({} as never, { handle: () => throwError(() => err) }))).rejects.toBe(err));
    span.end();
    return exporter.getFinishedSpans()[0];
  };

  it('records a redacted exception and sets ERROR only for 5xx/unexpected', async () => {
    const leak = new InternalServerErrorException('db failed password=hunter2-secret Bearer abc.def.ghi');
    const s5 = await run(leak);
    const ev = s5.events.find((e) => e.name === 'exception')!;
    expect(JSON.stringify(ev.attributes)).not.toMatch(/hunter2-secret|abc\.def\.ghi/);
    expect(s5.status.code).toBe(SpanStatusCode.ERROR);
    expect(s5.status.message).not.toMatch(/hunter2-secret/);
    exporter.reset();
    const s4 = await run(new BadRequestException('bad token=hunter2-secret'));
    expect(s4.events.some((e) => e.name === 'exception')).toBe(true);
    expect(JSON.stringify(s4.events)).not.toContain('hunter2-secret');
    expect(s4.status.code).not.toBe(SpanStatusCode.ERROR);
    exporter.reset();
    expect((await run(new Error('boom'))).status.code).toBe(SpanStatusCode.ERROR);
    exporter.reset();
    const ws = await run(new WsException('bad payload'));
    expect(ws.events.some((e) => e.name === 'exception')).toBe(true);
    expect(ws.status.code).not.toBe(SpanStatusCode.ERROR);
    await expect(lastValueFrom(new ExceptionSpanInterceptor().intercept({} as never, { handle: () => of(1) }))).resolves.toBe(1);
  });

  it('resource carries service.version and deployment.environment', () => {
    const env = readObservabilityEnv({ APP_VERSION: '1.2.3', NODE_ENV: 'production' });
    expect(resourceAttributes('dtsolar-api', env)).toEqual({ 'service.name': 'dtsolar-api', 'service.version': '1.2.3', 'deployment.environment': 'production' });
    expect(readObservabilityEnv({})).toMatchObject({ serviceVersion: 'unknown', deploymentEnvironment: 'development' });
  });
});

describe('dropped telemetry warning (#392)', () => {
  it('warns at most once per minute', () => {
    let t = 0; const out: string[] = [];
    const w = new DropWarner((l) => out.push(l), () => t);
    w.warn('a'); w.warn('b', 4); t = 59_000; w.warn('a');
    expect(out).toHaveLength(1);
    t = 61_000; w.warn('a');
    expect(out).toHaveLength(2);
    expect(out[1]).toContain('6 item(s)');
  });

  it('blackhole: unreachable OTLP + VictoriaLogs never slow the caller and yield exactly one warning', async () => {
    const out: string[] = [];
    const warner = new DropWarner((l) => out.push(l));
    const exporter = warnOnExportFailure(new OTLPTraceExporter({ url: 'http://127.0.0.1:9/v1/traces', timeoutMillis: 300 }), warner);
    const sink = new VictoriaLogsSink({ ...OPTS, exportTimeoutMs: 300 }, () => undefined, undefined, 200, 1000, warner);
    const t0 = process.hrtime.bigint();
    for (let i = 0; i < 50; i++) sink.hook(rec({ msg: `m${i}` }));
    const ms = Number(process.hrtime.bigint() - t0) / 1e6;
    expect(ms).toBeLessThan(500); // hook is synchronous, no await on the export path
    const mem = new InMemorySpanExporter();
    const tp = new TracerProvider({ spanProcessors: [new SimpleSpanProcessor({ exporter: mem })] });
    tp.getTracer('t').startSpan('x').end();
    const results: number[] = [];
    for (let i = 0; i < 3; i++) await new Promise<void>((r) => exporter.export(mem.getFinishedSpans(), (res) => { results.push(res.code); r(); }));
    expect(results.every((c) => c !== 0)).toBe(true);
    await sink.flush();
    expect(sink.dropped).toBeGreaterThan(0);
    expect(out).toHaveLength(1);
    expect(out[0]).toContain('[observability] WARN telemetry dropped');
  });
});


describe('span sanitizing on every end path (#392)', () => {
  it('strips query values and client ip/user-agent on success, thrown error and abort', () => {
    const mem = new InMemorySpanExporter();
    const tp = new TracerProvider({ spanProcessors: [new SanitizeAttributes(), new SimpleSpanProcessor({ exporter: mem })] });
    const tracer = tp.getTracer('t');
    const raw = { 'http.url': 'http://h/a?token=SEKRET1&x=2', 'http.target': '/a?token=SEKRET1', 'url.full': 'http://h/a?token=SEKRET1', 'url.query': 'token=SEKRET1',
      'http.client_ip': '10.1.2.3', 'net.peer.ip': '10.1.2.3', 'client.address': '10.1.2.3', 'network.peer.address': '10.1.2.3', 'http.user_agent': 'UAAGENT', 'user_agent.original': 'UAAGENT' };
    const ok = tracer.startSpan('ok', { kind: SpanKind.SERVER, attributes: raw }); ok.end();
    const err = tracer.startSpan('err', { kind: SpanKind.SERVER, attributes: raw }); err.recordException(new Error('boom')); err.setStatus({ code: SpanStatusCode.ERROR }); err.end();
    const aborted = tracer.startSpan('abort', { kind: SpanKind.SERVER, attributes: raw }); aborted.setAttribute('http.request.aborted', true); aborted.end(); // no response-end hook ever ran
    const spans = mem.getFinishedSpans();
    expect(spans).toHaveLength(3);
    for (const s of spans) {
      const j = JSON.stringify(s.attributes);
      expect(j).not.toMatch(/SEKRET1|10\.1\.2\.3|UAAGENT/);
      expect(s.attributes['url.query']).toBe('token=[redacted]');
      expect(s.attributes['http.url']).toBe('http://h/a?token=[redacted]&x=[redacted]');
    }
  });

  it('leaves no secret from an exception message/stack, status message or string arrays on the exported span', () => {
    const mem = new InMemorySpanExporter();
    const tp = new TracerProvider({ spanProcessors: [new SanitizeAttributes(), new SimpleSpanProcessor({ exporter: mem })] });
    const sp = tp.getTracer('t').startSpan('GET', { kind: SpanKind.SERVER, attributes: { 'http.request.header.x': ['/api/v1/x?token=SECRET'] } });
    const e = new Error('upstream failed GET /api/v1/x?token=SECRET&a=1');
    sp.recordException(e);
    sp.setStatus({ code: SpanStatusCode.ERROR, message: e.message });
    sp.end();
    const x = mem.getFinishedSpans()[0];
    expect(JSON.stringify([x.attributes, x.events, x.status])).not.toContain('SECRET');
  });

  it('keeps peer/server address on CLIENT spans (only SERVER spans are stripped)', () => {
    const mem = new InMemorySpanExporter();
    const tp = new TracerProvider({ spanProcessors: [new SanitizeAttributes(), new SimpleSpanProcessor({ exporter: mem })] });
    tp.getTracer('t').startSpan('pg', { kind: SpanKind.CLIENT, attributes: { 'net.peer.ip': '10.0.0.5', 'server.address': 'db.internal' } }).end();
    expect(mem.getFinishedSpans()[0].attributes).toMatchObject({ 'net.peer.ip': '10.0.0.5', 'server.address': 'db.internal' });
  });
});
