import 'reflect-metadata';
import Redis from 'ioredis';
import { loadEnv, readEnv } from '../src/config/env';
import { redisOptions } from '../src/config/redis';
import { RedisThrottlerStorage, type BudgetEntry } from '../src/throttle/redis-throttler-storage';
import { purgeOwnQueueKeys } from './helpers';

loadEnv();
const NAME = 'bt-redis-test';
const MIN = 60_000;
const DAY = 86_400_000;

describe('RedisThrottlerStorage.consumeAll (real Redis)', () => {
  const cfg = readEnv();
  const prefix = process.env.QUEUE_PREFIX!;
  let storage: RedisThrottlerStorage; let raw: Redis;
  const key = (k: string) => `${prefix}:throttle:{${NAME}}:${k}`;
  const entries = (cost: number): BudgetEntry[] => [['u', MIN, 5, cost], ['o', MIN, 2, cost], ['od', DAY, 100, cost], ['g', DAY, 100, cost]];
  const dump = async () => Object.fromEntries(await Promise.all((await raw.keys(`${prefix}:*`)).sort().map(async (k) => [k, await raw.get(k)] as const)));

  beforeAll(async () => {
    storage = new RedisThrottlerStorage({ ...cfg, queuePrefix: prefix } as never);
    raw = new Redis(redisOptions(cfg.redis));
    // The storage client connects in the background; it answers null (fail open) until ready.
    for (let i = 0; i < 30 && (await storage.consumeAll([['warmup', MIN, 1, 1]], NAME)) === null; i++) await new Promise((r) => setTimeout(r, 100));
    await purgeOwnQueueKeys(raw, prefix);
  });
  afterAll(async () => { await purgeOwnQueueKeys(raw, prefix); raw.disconnect(); await storage.onModuleDestroy(); });

  it('charges every key and sets each TTL (about 60 s and about 24 h)', async () => {
    expect(await storage.consumeAll(entries(2), NAME)).toBe(0);
    for (const k of ['u', 'o']) { expect(await raw.get(key(k))).toBe('2'); const t = await raw.pttl(key(k)); expect(t).toBeGreaterThan(MIN - 5000); expect(t).toBeLessThanOrEqual(MIN); }
    for (const k of ['od', 'g']) { expect(await raw.get(key(k))).toBe('2'); const t = await raw.pttl(key(k)); expect(t).toBeGreaterThan(DAY - 5000); expect(t).toBeLessThanOrEqual(DAY); }
  });

  it('a rejection at org level returns its 1-based index and changes nothing (values and key set)', async () => {
    const before = await dump();
    expect(await storage.consumeAll(entries(1), NAME)).toBe(2); // org limit 2 already used
    expect(await dump()).toEqual(before);
    // a brand-new user key in the same call must not be created either
    expect(await storage.consumeAll([['u2', MIN, 5, 1], ['o', MIN, 2, 1]], NAME)).toBe(2);
    expect(await dump()).toEqual(before);
  });
});
