import 'reflect-metadata';
import { QueueEvents } from 'bullmq';
import Redis from 'ioredis';
import { purgeOwnQueueKeys } from './helpers';
import { loadEnv, readEnv } from '../src/config/env';
import { currentContext } from '../src/core/request-context';
import { QueueProcessor, QueueProducer, type JobHandler } from '../src/core/queue';

loadEnv();
const env = readEnv();
const QUEUE = `test-core-queue-${Date.now().toString(36)}`;
const seen: { org?: string; ctxOrg?: string; jobName?: string }[] = [];
let attempts = 0;
let idempotentRuns = 0;

class Producer extends QueueProducer {
  constructor() { super(QUEUE, env); }
  tenantJob(user: { organizationId: string }) { return this.enqueue('t.tenant', { n: 1 }, { user }); }
  systemJob() { return this.enqueue('t.system', {}); }
  flaky() { return this.enqueue('t.flaky', {}, { backoff: { type: 'fixed', delay: 50 } }); }
  once(key: string) { return this.enqueue('t.once', {}, { jobId: `once-${key}`, removeOnComplete: false }); }
  q() { return this.queue; }
}

class Processor extends QueueProcessor {
  protected readonly queueName = QUEUE;
  protected readonly handlers: Record<string, JobHandler<never, unknown>> = {
    't.tenant': async (c) => { seen.push({ org: c.requireOrganizationId(), ctxOrg: currentContext()?.organizationId, jobName: currentContext()?.jobName }); return 'ok'; },
    't.system': async (c) => c.requireOrganizationId(),
    't.flaky': async () => { attempts += 1; if (attempts < 3) throw new Error('transient'); return attempts; },
    't.once': async () => { idempotentRuns += 1; return idempotentRuns; },
  };
  constructor() { super(env); }
}

describe('core queue base', () => {
  const producer = new Producer();
  const processor = new Processor();
  let events: QueueEvents;
  beforeAll(async () => {
    await processor.onModuleInit();
    events = new QueueEvents(QUEUE, { connection: { host: env.redis.host, port: env.redis.port }, prefix: env.queuePrefix });
    await events.waitUntilReady();
  });
  afterAll(async () => {
    await producer.q().obliterate({ force: true });
    await events.close();
    await processor.onModuleDestroy();
    await producer.onModuleDestroy();
    const raw = new Redis({ host: env.redis.host, port: env.redis.port });
    await purgeOwnQueueKeys(raw, env.queuePrefix);
    raw.disconnect();
  });
  const wait = async (id: string) => (await producer.q().getJob(id))!.waitUntilFinished(events, 15000);

  it('copies organizationId from the verified user into the payload; the handler runs inside the job context', async () => {
    const id = await producer.tenantJob({ organizationId: '42' });
    expect(((await producer.q().getJob(id))!.data as { organizationId: string }).organizationId).toBe('42');
    expect(await wait(id)).toBe('ok');
    expect(seen).toEqual([{ org: '42', ctxOrg: '42', jobName: 't.tenant' }]);
  });

  it('rejects a non-decimal org id at enqueue; system jobs have no tenant and requireOrganizationId fails them permanently-ish', async () => {
    await expect(producer.tenantJob({ organizationId: '1 OR 1' })).rejects.toThrow(/decimal/);
    const job = await producer.q().getJob(await producer.systemJob());
    expect(job!.data.organizationId).toBeUndefined();
    // the handler for a system job that calls requireOrganizationId() fails with the explicit message
    await expect(processor.run({ name: 't.system', id: '9', data: {} } as never)).rejects.toThrow('Job t.system needs an organizationId');
  });

  it('retries a transient failure with backoff until it succeeds', async () => {
    expect(await wait(await producer.flaky())).toBe(3);
    expect(attempts).toBe(3);
  });

  it('jobId dedupes: enqueueing the same key twice runs the handler once', async () => {
    const a = await producer.once('x');
    const b = await producer.once('x');
    expect(b).toBe(a);
    await wait(a);
    expect(idempotentRuns).toBe(1);
  });

  it('unknown jobs and invalid payload org ids fail', async () => {
    const fake = (name: string, data: object) => ({ name, id: '1', data }) as never;
    expect(() => processor.run(fake('nope', {}))).toThrow(/Unknown job/);
    expect(() => processor.run(fake('t.tenant', { organizationId: '*' }))).toThrow(/invalid organizationId/);
  });
});
