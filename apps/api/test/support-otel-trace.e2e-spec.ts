import 'reflect-metadata';
import { context, trace } from '@opentelemetry/api';
import { AsyncLocalStorageContextManager } from '@opentelemetry/context-async-hooks';
import { InMemorySpanExporter, SimpleSpanProcessor, TracerProvider } from '@opentelemetry/sdk-trace';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import Redis from 'ioredis';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { runSeed } from '../src/database/seeds/seed';
import { loadEnv, readEnv } from '../src/config/env';
import { redisOptions } from '../src/config/redis';
import { setLogTraceProvider } from '../src/core/logging';
import { logBuffer } from '../src/modules/logs/log-buffer';
import { bearer, loginToken, purgeOwnQueueKeys } from './helpers';

/** #394: the report request's OTel trace id and the traced log rows are stored (32 hex); with observability off they stay null. */
loadEnv();
process.env.LOG_LEVEL = 'log';
process.env.LOG_FORMAT = 'json';
const D = 'OTELTEST';
const rnd = () => Math.random().toString(36).slice(2, 10);
let app: INestApplication; let ds: DataSource; let tok: string; let traced = true;

beforeAll(async () => {
  context.setGlobalContextManager(new AsyncLocalStorageContextManager().enable());
  trace.setGlobalTracerProvider(new TracerProvider({ spanProcessors: [new SimpleSpanProcessor({ exporter: new InMemorySpanExporter() })] }));
  setLogTraceProvider(() => { const sc = trace.getActiveSpan()?.spanContext(); return sc && { traceId: sc.traceId, spanId: sc.spanId }; });
  const { AppModule } = await import('../src/app.module');
  const { setupApp } = await import('../src/app.setup');
  app = (await Test.createTestingModule({ imports: [AppModule] }).compile()).createNestApplication();
  // Stands in for the HTTP instrumentation: one active server span per request.
  app.use((_req: unknown, _res: unknown, next: () => void) => {
    if (!traced) return next();
    trace.getTracer('test').startActiveSpan('http', (span) => { try { next(); } finally { span.end(); } });
  });
  setupApp(app);
  await app.init();
  ds = app.get(DataSource);
  await runSeed(ds);
  await ds.query(`DELETE FROM support_reports WHERE description LIKE '${D}%'`);
  tok = await loginToken(app, 'DTSOLAR', 'tech@dtsolar.vn');
});
afterAll(async () => {
  await ds?.query(`DELETE FROM support_reports WHERE description LIKE '${D}%'`);
  setLogTraceProvider(undefined); trace.disable(); context.disable();
  await app?.close();
  const raw = new Redis(redisOptions(readEnv().redis));
  try { await purgeOwnQueueKeys(raw, process.env.QUEUE_PREFIX!); } finally { raw.disconnect(); }
});

const send = (reqId: string, body: Record<string, unknown> = {}) => request(app.getHttpServer()).post('/api/v1/support/reports').set(bearer(tok)).set('X-Request-Id', reqId)
  .send({ route: '/x', includeDiagnostics: true, description: `${D} ${rnd()} nút lưu lỗi`, ...body });

describe('otel trace id capture (#394)', () => {
  it('stores the report request trace id and tags app_logs rows of that request', async () => {
    const reqId = `req-${rnd()}-otel`;
    const r = await send(reqId).expect(202);
    const db = (await ds.query('SELECT trace_id, otel_trace_id FROM support_reports WHERE id = $1', [r.body.id]))[0];
    expect(db.trace_id).toBe(reqId);
    expect(db.otel_trace_id).toMatch(/^[0-9a-f]{32}$/);
    expect(db.otel_trace_id).not.toMatch(/^0+$/);
    await logBuffer.flush();
    const logs = await ds.query('SELECT trace_id, otel_trace_id FROM app_logs WHERE trace_id = $1 AND otel_trace_id IS NOT NULL', [reqId]);
    expect(logs.length).toBeGreaterThan(0);
    expect(logs.every((l: { otel_trace_id: string }) => l.otel_trace_id === db.otel_trace_id)).toBe(true);
  });

  it('stays null when there is no active span', async () => {
    traced = false;
    try {
      const r = await send(`req-${rnd()}-off`).expect(202);
      expect((await ds.query('SELECT otel_trace_id FROM support_reports WHERE id = $1', [r.body.id]))[0].otel_trace_id).toBeNull();
    } finally { traced = true; }
  });

  it('keeps only valid otelTraceId on client net events', async () => {
    const good = 'a'.repeat(31) + '1';
    const net = (otelTraceId: unknown) => ({ t: 1, type: 'net', method: 'GET', path: '/a', status: 500, ms: 1, otelTraceId });
    const r = await send(`req-${rnd()}-ev`, { clientEvents: [net(good), net('A'.repeat(32)), net('0'.repeat(32)), net('x"} injected'), net(7)] }).expect(202);
    const ev = JSON.parse((await ds.query('SELECT client_events FROM support_reports WHERE id = $1', [r.body.id]))[0].client_events);
    expect(ev.map((e: { otelTraceId?: string }) => e.otelTraceId)).toEqual([good, undefined, undefined, undefined, undefined]);
  });
});
