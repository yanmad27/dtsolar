import 'reflect-metadata';
import { context, trace } from '@opentelemetry/api';
import { AsyncLocalStorageContextManager } from '@opentelemetry/context-async-hooks';
import { InMemorySpanExporter, SimpleSpanProcessor, TracerProvider } from '@opentelemetry/sdk-trace';
import { Queue } from 'bullmq';
import Redis from 'ioredis';
import { loadEnv, readEnv } from '../src/config/env';
import { AppLogger, setLogTraceProvider } from '../src/core/logging';
import { QueueProcessor, setJobContextPropagator, type JobHandler } from '../src/core/queue';
import { createJobPropagator } from '../src/observability/job-propagator';
import { purgeOwnQueueKeys } from './helpers';

/** Real Redis + real BullMQ worker: a repeatable (carrier-less) job's handler and completed-listener logs share one traceId (#390). */
loadEnv();
const env = readEnv();
const QUEUE = 'root-span';
const lines: Array<Record<string, unknown>> = [];

class Proc extends QueueProcessor {
  protected readonly queueName = QUEUE;
  protected readonly handlers: Record<string, JobHandler<never, unknown>> = { 'rs.tick': (async () => { trace.getTracer('pg').startSpan('pg.query').end(); return 'ok'; }) as never };
  constructor() {
    super(env);
    const logger = new AppLogger({ format: 'json', level: 'log', sink: (l) => lines.push(JSON.parse(l)) });
    (this as unknown as { log: unknown }).log = { log: (m: string) => logger.log(m, 'P'), error: (m: string) => logger.error(m, 'P') };
  }
}

describe('scheduled job root span (real Redis)', () => {
  const exporter = new InMemorySpanExporter();
  const proc = new Proc();
  const queue = new Queue(QUEUE, { connection: { host: env.redis.host, port: env.redis.port }, prefix: env.queuePrefix });
  beforeAll(() => {
    context.setGlobalContextManager(new AsyncLocalStorageContextManager().enable());
    trace.setGlobalTracerProvider(new TracerProvider({ spanProcessors: [new SimpleSpanProcessor({ exporter })] }));
    setLogTraceProvider(() => { const sc = trace.getActiveSpan()?.spanContext(); return sc && { traceId: sc.traceId, spanId: sc.spanId }; });
    setJobContextPropagator(createJobPropagator({ traceScheduledJobs: true }));
  });
  afterAll(async () => {
    setJobContextPropagator(undefined); setLogTraceProvider(undefined); trace.disable(); context.disable();
    await proc.onModuleDestroy(); await queue.obliterate({ force: true }).catch(() => undefined); await queue.close();
    const raw = new Redis({ host: env.redis.host, port: env.redis.port });
    await purgeOwnQueueKeys(raw, env.queuePrefix); raw.disconnect();
  });

  it('handler and completed listener log one traceId; pg-like child hangs under the root', async () => {
    await proc.onModuleInit();
    await queue.upsertJobScheduler('rs-sched', { every: 200 }, { name: 'rs.tick', data: {} });
    const deadline = Date.now() + 15_000;
    while (Date.now() < deadline && !lines.some((l) => String(l.msg).includes('completed'))) await new Promise((r) => setTimeout(r, 100));
    const started = lines.find((l) => String(l.msg).includes('started'))!;
    const completed = lines.find((l) => String(l.msg).includes('completed'))!;
    expect(started?.traceId).toMatch(/^[0-9a-f]{32}$/);
    expect(completed?.traceId).toBe(started.traceId);
    expect(completed?.spanId).toBe(started.spanId);
    const root = exporter.getFinishedSpans().find((s) => s.name.startsWith('bullmq.job') && s.spanContext().traceId === started.traceId)!;
    expect(root.parentSpanContext).toBeUndefined();
    expect(root.attributes['messaging.destination.name']).toBe(QUEUE);
    const child = exporter.getFinishedSpans().find((s) => s.name === 'pg.query' && s.spanContext().traceId === started.traceId)!;
    expect(child.parentSpanContext?.spanId).toBe(root.spanContext().spanId);
  }, 30_000);
});
