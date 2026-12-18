import { Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { Job, Queue, Worker, type JobsOptions, type RepeatOptions } from 'bullmq';
import type { AppEnv } from '../config/env';
import { redisOptions } from '../config/redis';
import type { AuthUser } from '../common/decorators';
import { isDecimalId } from './validators';
import { currentContext, runWithContext, SAFE_TRACE_ID, type RequestContext } from './request-context';

/**
 * Background jobs. Producer (API) = `QueueProducer`, consumer (worker process) = `QueueProcessor`.
 *
 * Tenant rule: `organizationId` is never read from user input. The producer copies it from the verified JWT user
 * (`enqueue(name, data, { user })`) into the job payload; the processor only trusts that field.
 *
 * Retry / idempotency pattern:
 *  - jobs retry (default 3 attempts, exponential backoff from 2 s) – so a handler MUST be safe to run twice
 *    (upserts / "set state" instead of "increment", or check-then-skip on a marker row).
 *  - pass `jobId` to enqueue to dedupe: while a job with that id exists in Redis, a second enqueue is ignored
 *    (e.g. `jobId: `alert-analysis-${alertId}``). BullMQ rejects ':' in custom ids – use '-' or '_'.
 *  - throw `UnrecoverableError` (from 'bullmq') for permanent failures (bad payload) to skip the retries.
 */
export interface JobMeta {
  /** Tenant the job works for; absent for system jobs (e.g. purge across all orgs). */
  organizationId?: string;
  /** Request id of the API call that enqueued it (log correlation). */
  requestId?: string;
  /** Verified user of the enqueuing request (copied from the ambient context, never from job input). */
  userId?: string;
  /** Client session label of the enqueuing request (X-Session-Id); a label only. */
  sessionId?: string;
  /** Opaque trace-context carrier written by the registered `JobContextPropagator` (absent when none). */
  traceCarrier?: Record<string, string>;
}
export type JobData<T extends object = object> = T & JobMeta;

/** Hook for trace-context propagation across the queue. Default: none (no-op). Both methods are called defensively. */
export interface JobContextPropagator {
  /** Producer side: snapshot the active trace context into a string carrier. */
  inject(): Record<string, string> | undefined;
  /** Worker side: run `run` inside the context described by `carrier`. */
  extract<T>(carrier: Record<string, string>, run: () => T, info?: JobSpanInfo): T;
}
/** Optional extra context for `extract`: `key` identifies one job attempt (shared by handler + listeners), `carrierless` marks scheduled/repeatable jobs. */
export interface JobSpanInfo { key: object; queue?: string; attempt: number; carrierless: boolean }
let propagator: JobContextPropagator | undefined;
/** Register (or clear with `undefined`) the propagator. */
export const setJobContextPropagator = (p: JobContextPropagator | undefined): void => { propagator = p; };
const injectCarrier = (): Record<string, string> | undefined => {
  if (!propagator) return undefined;
  try {
    const c = propagator.inject();
    return c && typeof c === 'object' && Object.keys(c).length ? c : undefined;
  } catch { return undefined; }
};
/** Runs `run` inside the job's trace context; if the propagator throws before running it, `run` still runs once (outside). */
function withExtracted<T>(job: Job<JobData> | undefined, run: () => T): T {
  const raw = job?.data?.traceCarrier;
  const hasCarrier = !!raw && typeof raw === 'object';
  if (!propagator || !job) return run();
  const carrier: Record<string, string> = hasCarrier ? raw : {};
  const info: JobSpanInfo = { key: job, queue: job.queueName, attempt: (job.attemptsMade ?? 0) + 1, carrierless: !hasCarrier };
  let started = false;
  const once = () => { started = true; return run(); };
  try {
    const r = propagator.extract(carrier, once, info);
    return started ? r : run(); // an extract that never invoked `run` must not swallow the job
  } catch (e) {
    if (started) throw e; // the handler itself failed: propagate
    return run();
  }
}

export const DEFAULT_JOB_OPTIONS: JobsOptions = {
  attempts: 3,
  backoff: { type: 'exponential', delay: 2000 },
  removeOnComplete: 100,
  removeOnFail: 500,
};

const connectionOf = (env: Pick<AppEnv, 'redis' | 'queuePrefix'>) => redisOptions(env.redis);

export interface EnqueueOptions extends Omit<JobsOptions, 'jobId'> {
  /** Verified caller: the job runs for this user's organization. */
  user?: Pick<AuthUser, 'organizationId'>;
  /** Idempotency key: an existing job with the same id makes this call a no-op returning the same id. */
  jobId?: string;
}

/** Producer side (API process). Extend with the queue name and typed `enqueueXxx` methods. */
export abstract class QueueProducer implements OnModuleDestroy {
  protected readonly queue: Queue;
  protected constructor(queueName: string, env: Pick<AppEnv, 'redis' | 'queuePrefix'>) {
    this.queue = new Queue(queueName, { connection: connectionOf(env), prefix: env.queuePrefix, defaultJobOptions: DEFAULT_JOB_OPTIONS });
    this.queue.on('error', () => undefined);
  }
  protected async enqueue<T extends object>(jobName: string, data: T, opts: EnqueueOptions = {}): Promise<string> {
    const { user, ...jobOpts } = opts;
    if (user && !isDecimalId(user.organizationId)) throw new Error('enqueue: user.organizationId must be a decimal id');
    const ctx = currentContext();
    const payload: JobData<T> = { ...data, organizationId: user?.organizationId, requestId: ctx?.requestId, userId: ctx?.userId, sessionId: ctx?.sessionId };
    const traceCarrier = injectCarrier();
    if (traceCarrier) payload.traceCarrier = traceCarrier;
    const job = await this.queue.add(jobName, payload, jobOpts);
    return String(job.id);
  }
  async onModuleDestroy() {
    await this.queue.close();
  }
}

/** Context restored in the worker. Ids come only from job meta written by the producer; shapes are re-validated. */
function contextOfJob(job: Job<JobData>): RequestContext {
  const d = job.data ?? {};
  const org = d.organizationId !== undefined && isDecimalId(d.organizationId) ? d.organizationId : undefined;
  return {
    requestId: typeof d.requestId === 'string' && SAFE_TRACE_ID.test(d.requestId) ? d.requestId : undefined,
    sessionId: typeof d.sessionId === 'string' && SAFE_TRACE_ID.test(d.sessionId) ? d.sessionId : undefined,
    userId: typeof d.userId === 'string' && isDecimalId(d.userId) ? d.userId : undefined,
    organizationId: org, jobId: String(job.id), jobName: job.name,
  };
}

export interface JobContext<T extends object = object> {
  job: Job<JobData<T>>;
  data: JobData<T>;
  /** Organization of the job; throws for system jobs. Use in every handler that touches tenant data. */
  requireOrganizationId(): string;
}

export type JobHandler<T extends object = object, R = unknown> = (ctx: JobContext<T>) => Promise<R>;

export interface JobSchedule { id: string; pattern: string; jobName: string; data?: object; repeat?: Omit<RepeatOptions, 'pattern'> }

/**
 * Consumer side: runs only in the worker process. Subclass, implement `queueName` + `handlers`, add the class to
 * WorkerModule providers. Each job runs inside a request context (jobId/jobName/organizationId) so logs correlate.
 */
export abstract class QueueProcessor implements OnModuleInit, OnModuleDestroy {
  protected readonly log = new Logger(this.constructor.name);
  protected abstract readonly queueName: string;
  protected readonly concurrency: number = 2;
  /** job name → handler. Unknown names fail permanently. */
  protected abstract readonly handlers: Record<string, JobHandler<never, unknown>>;
  /** Repeatable jobs, upserted at startup (one schedule per id, survives restarts). */
  protected readonly schedules: JobSchedule[] = [];
  private worker?: Worker;
  private scheduler?: Queue;
  protected constructor(private readonly env: Pick<AppEnv, 'redis' | 'queuePrefix'>) {}

  async onModuleInit() {
    const connection = connectionOf(this.env);
    this.worker = new Worker(this.queueName, (job) => this.run(job as Job<JobData>), { connection, prefix: this.env.queuePrefix, concurrency: this.concurrency });
    this.worker.on('completed', (j) => this.logCompleted(j as Job<JobData>));
    this.worker.on('failed', (j, e) => this.logFailed(j as Job<JobData> | undefined, e));
    this.worker.on('error', (e) => this.log.error(e.message));
    if (this.schedules.length) {
      this.scheduler = new Queue(this.queueName, { connection, prefix: this.env.queuePrefix, defaultJobOptions: DEFAULT_JOB_OPTIONS });
      this.scheduler.on('error', () => undefined);
      for (const s of this.schedules) {
        await this.scheduler.upsertJobScheduler(s.id, { pattern: s.pattern, ...s.repeat }, { name: s.jobName, data: s.data ?? {} });
      }
    }
    this.log.log(`worker listening on queue "${this.queueName}"`);
  }

  /** Listener bodies run inside the job's context so their log lines carry requestId/jobId/etc. */
  logCompleted(j: Job<JobData>): void {
    withExtracted(j, () => runWithContext(contextOfJob(j), () => this.log.log(`job ${j.name}#${j.id} completed`)));
  }
  logFailed(j: Job<JobData> | undefined, e: Error): void {
    withExtracted(j, () => runWithContext(j ? contextOfJob(j) : {}, () =>
      this.log.error(`job ${j?.name}#${j?.id} failed (attempt ${j?.attemptsMade}/${j?.opts.attempts ?? 1}): ${e.message}`)));
  }

  /** Public so tests can run a job without Redis round-trips. */
  run(job: Job<JobData>): Promise<unknown> {
    const handler = this.handlers[job.name] as JobHandler<object, unknown> | undefined;
    if (!handler) throw new Error(`Unknown job ${job.name}`);
    const organizationId = job.data?.organizationId;
    if (organizationId !== undefined && !isDecimalId(organizationId)) throw new Error('Job payload has an invalid organizationId');
    const ctx: JobContext = {
      job, data: job.data ?? {},
      requireOrganizationId: () => {
        if (!organizationId) throw new Error(`Job ${job.name} needs an organizationId`);
        return organizationId;
      },
    };
    return withExtracted(job, () => runWithContext(contextOfJob(job), () => {
      this.log?.log(`job ${job.name}#${job.id} started`); // optional: some tests build processors without the constructor
      return handler(ctx);
    }));
  }

  async onModuleDestroy() {
    await this.worker?.close();
    await this.scheduler?.close();
  }
}
