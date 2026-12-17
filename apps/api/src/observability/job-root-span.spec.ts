import { context, trace } from '@opentelemetry/api';
import { AsyncLocalStorageContextManager } from '@opentelemetry/context-async-hooks';
import { InMemorySpanExporter, SimpleSpanProcessor, TracerProvider } from '@opentelemetry/sdk-trace';
import { readObservabilityEnv } from '../config/env';
import { AppLogger, setLogTraceProvider, type LogRecord } from '../core/logging';
import { QueueProcessor, setJobContextPropagator, type JobHandler } from '../core/queue';
import { createJobPropagator } from './job-propagator';

class P extends QueueProcessor {
  protected readonly queueName = 'q-test';
  protected readonly handlers: Record<string, JobHandler<never, unknown>> = {
    tick: async () => { trace.getTracer('pg').startSpan('pg.query').end(); return 1; },
    boom: async () => { throw new Error('bad'); },
  };
  constructor() { super({ redis: {} as never, queuePrefix: 'x' }); }
}
const fakeJob = (name: string, extra: object = {}) => ({ id: '7', name, queueName: 'q-test', attemptsMade: 0, opts: { attempts: 3 }, data: { secret: 'S3CR3T' }, ...extra }) as never;

describe('scheduled job root span (#390)', () => {
  const exporter = new InMemorySpanExporter();
  const lines: string[] = []; const recs: LogRecord[] = [];
  beforeAll(() => {
    context.setGlobalContextManager(new AsyncLocalStorageContextManager().enable());
    trace.setGlobalTracerProvider(new TracerProvider({ spanProcessors: [new SimpleSpanProcessor({ exporter })] }));
    setLogTraceProvider(() => { const sc = trace.getActiveSpan()?.spanContext(); return sc && { traceId: sc.traceId, spanId: sc.spanId }; });
  });
  afterAll(() => { trace.disable(); context.disable(); setLogTraceProvider(undefined); setJobContextPropagator(undefined); });
  beforeEach(() => { exporter.reset(); lines.length = 0; recs.length = 0; });
  const logger = () => new AppLogger({ format: 'json', level: 'log', sink: (l) => lines.push(l), onRecord: (r) => { recs.push(r); } });
  const use = (opts?: { traceScheduledJobs?: boolean }) => {
    setJobContextPropagator(createJobPropagator(opts));
    const p = new P();
    (p as unknown as { log: unknown }).log = { log: (m: string) => logger().log(m, 'P'), error: (m: string) => logger().error(m, 'P') };
    return p;
  };

  it('carrier-less job: handler, completed and failed listeners share ONE root span', async () => {
    const p = use(); const job = fakeJob('tick');
    await p.run(job); p.logCompleted(job); p.logFailed(job, new Error('x'));
    await Promise.resolve();
    const jobs = exporter.getFinishedSpans().filter((s) => s.name.startsWith('bullmq.job'));
    expect(jobs).toHaveLength(1);
    const root = jobs[0];
    expect(root.parentSpanContext).toBeUndefined();
    expect(root.attributes).toMatchObject({ 'messaging.destination.name': 'q-test', 'job.attempt': 1 });
    expect(JSON.stringify(root.attributes)).not.toContain('S3CR3T');
    const child = exporter.getFinishedSpans().find((s) => s.name === 'pg.query')!;
    expect(child.parentSpanContext?.spanId).toBe(root.spanContext().spanId);
    const parsed = lines.map((l) => JSON.parse(l));
    expect(parsed.map((l) => l.msg)).toEqual(expect.arrayContaining([expect.stringContaining('started'), expect.stringContaining('completed'), expect.stringContaining('failed')]));
    expect(new Set(parsed.map((l) => l.traceId))).toEqual(new Set([root.spanContext().traceId]));
    expect(recs.every((r) => r.traceId === root.spanContext().traceId && r.spanId === root.spanContext().spanId)).toBe(true);
    expect(JSON.stringify(parsed)).not.toContain('S3CR3T');
  });

  it('a failing carrier-less handler marks the root span failed; a retry (new job object, attempt 2) gets its own span', async () => {
    const p = use();
    const job = fakeJob('boom'); await expect(p.run(job)).rejects.toThrow('bad'); p.logFailed(job, new Error('bad'));
    await expect(p.run(fakeJob('boom', { attemptsMade: 1 }))).rejects.toThrow('bad');
    await Promise.resolve();
    const jobs = exporter.getFinishedSpans().filter((s) => s.name.startsWith('bullmq.job'));
    expect(jobs).toHaveLength(2);
    expect(jobs[0].status.code).toBe(2);
    expect(jobs[1].attributes['job.attempt']).toBe(2);
  });

  it('OTEL_TRACE_SCHEDULED_JOBS=false: carrier-less jobs get no span', async () => {
    expect(readObservabilityEnv({ OTEL_TRACE_SCHEDULED_JOBS: 'false' }).traceScheduledJobs).toBe(false);
    expect(readObservabilityEnv({}).traceScheduledJobs).toBe(true);
    const p = use({ traceScheduledJobs: false }); const job = fakeJob('tick');
    await p.run(job); p.logCompleted(job);
    expect(exporter.getFinishedSpans().filter((s) => s.name.startsWith('bullmq.job'))).toHaveLength(0);
    expect(recs.every((r) => r.traceId === undefined)).toBe(true);
  });

  it('LogRecord has no traceId/spanId without an active span', () => {
    logger().log('plain', 'T');
    expect(recs[0].traceId).toBeUndefined(); expect(recs[0].spanId).toBeUndefined();
  });
});
