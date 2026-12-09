import 'reflect-metadata';
import { QueueEvents } from 'bullmq';
import Redis from 'ioredis';
import { loadEnv, readEnv, type AppEnv } from '../src/config/env';
import { QueueProcessor, QueueProducer, type JobHandler } from '../src/core/queue';
import { purgeOwnQueueKeys } from './helpers';

/** Two processes that share one Redis but use different databases (= different queue prefixes) must never share jobs. */
loadEnv();
const base = readEnv();
const A: AppEnv = { ...base, queuePrefix: `${base.queuePrefix}-a` };
const B: AppEnv = { ...base, queuePrefix: `${base.queuePrefix}-b` };
const QUEUE = 'isolation';
const ranOn: string[] = [];

class Producer extends QueueProducer {
  constructor(env: AppEnv) { super(QUEUE, env); }
  add(id: string) { return this.enqueue('iso.job', {}, { jobId: id }); }
}
class Proc extends QueueProcessor {
  protected readonly queueName = QUEUE;
  protected readonly handlers: Record<string, JobHandler<never, unknown>> = {};
  constructor(private readonly tag: string, env: AppEnv) {
    super(env);
    (this.handlers as Record<string, JobHandler>)['iso.job'] = async (ctx) => { ranOn.push(`${this.tag}:${ctx.job.id}`); return 'ok'; };
  }
}

describe('queue prefix isolation', () => {
  const producerA = new Producer(A);
  const procA = new Proc('A', A);
  const procB = new Proc('B', B);
  let eventsA: QueueEvents;
  beforeAll(async () => {
    eventsA = new QueueEvents(QUEUE, { connection: { host: base.redis.host, port: base.redis.port }, prefix: A.queuePrefix });
    await eventsA.waitUntilReady();
  });
  afterAll(async () => {
    await eventsA.close();
    await procA.onModuleDestroy();
    await procB.onModuleDestroy();
    await producerA.onModuleDestroy();
    const raw = new Redis({ host: base.redis.host, port: base.redis.port });
    await purgeOwnQueueKeys(raw, A.queuePrefix);
    await purgeOwnQueueKeys(raw, B.queuePrefix);
    raw.disconnect();
  });

  it('a job enqueued under prefix A is never processed by a worker on prefix B', async () => {
    await procB.onModuleInit(); // only B is listening first
    const id = await producerA.add('iso-1');
    await new Promise((r) => setTimeout(r, 1500));
    expect(ranOn).toEqual([]); // B ignored it, it still waits under A
    await procA.onModuleInit();
    const job = await (producerA as unknown as { queue: { getJob(id: string): Promise<{ waitUntilFinished(e: QueueEvents, t: number): Promise<unknown> }> } }).queue.getJob(id);
    await job.waitUntilFinished(eventsA, 15000);
    expect(ranOn).toEqual(['A:iso-1']);
  });

  it('the prefix is derived from DB_NAME unless QUEUE_PREFIX is set', () => {
    const e = { JWT_SECRET: 'x'.repeat(40), DB_NAME: 'helio_x', DB_USER: 'u', DB_PASSWORD: 'p' };
    expect(readEnv(e).queuePrefix).toBe('helio-helio_x');
    expect(readEnv({ ...e, QUEUE_PREFIX: 'custom' }).queuePrefix).toBe('custom');
    expect(() => readEnv({ ...e, QUEUE_PREFIX: 'bad:prefix' })).toThrow(/QUEUE_PREFIX/);
  });
});
