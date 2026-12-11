import 'reflect-metadata';
import { Queue, QueueEvents } from 'bullmq';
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
  const producerB = new Producer(B);
  const procA = new Proc('A', A);
  const procB = new Proc('B', B);
  const connection = { host: base.redis.host, port: base.redis.port };
  let eventsA: QueueEvents;
  let eventsB: QueueEvents;
  const job = (p: Producer, id: string) => (p as unknown as { queue: Queue }).queue.getJob(id);
  beforeAll(async () => {
    eventsA = new QueueEvents(QUEUE, { connection, prefix: A.queuePrefix });
    eventsB = new QueueEvents(QUEUE, { connection, prefix: B.queuePrefix });
    await Promise.all([eventsA.waitUntilReady(), eventsB.waitUntilReady()]);
  });
  afterAll(async () => {
    await eventsA.close();
    await eventsB.close();
    await procA.onModuleDestroy();
    await procB.onModuleDestroy();
    await producerA.onModuleDestroy();
    await producerB.onModuleDestroy();
    const raw = new Redis({ host: base.redis.host, port: base.redis.port });
    await purgeOwnQueueKeys(raw, A.queuePrefix);
    await purgeOwnQueueKeys(raw, B.queuePrefix);
    raw.disconnect();
  });

  it('a job enqueued under prefix A is never processed by a healthy worker on prefix B', async () => {
    await procB.onModuleInit(); // only B is listening
    const idA = await producerA.add('iso-a');
    const idB = await producerB.add('iso-b');
    // B is proven alive and consuming: its own job completes
    await (await job(producerB, idB))!.waitUntilFinished(eventsB, 15000);
    expect(ranOn).toEqual(['B:iso-b']);
    // ...while A's job, enqueued before it, is still waiting in A's queue (state, not a timer)
    expect(await (await job(producerA, idA))!.getState()).toBe('waiting');
    // now A's own worker picks it up
    await procA.onModuleInit();
    await (await job(producerA, idA))!.waitUntilFinished(eventsA, 15000);
    expect(ranOn).toEqual(['B:iso-b', 'A:iso-a']);
  });

  it('the prefix is derived from DB_NAME unless QUEUE_PREFIX is set', () => {
    const e = { JWT_SECRET: 'x'.repeat(40), DB_NAME: 'dtsolar_x', DB_USER: 'u', DB_PASSWORD: 'p' };
    expect(readEnv(e).queuePrefix).toBe('dtsolar-dtsolar_x');
    expect(readEnv({ ...e, QUEUE_PREFIX: 'custom' }).queuePrefix).toBe('custom');
    expect(() => readEnv({ ...e, QUEUE_PREFIX: 'bad:prefix' })).toThrow(/QUEUE_PREFIX/);
  });
});
