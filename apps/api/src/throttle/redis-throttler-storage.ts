import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import type { ThrottlerStorage } from '@nestjs/throttler';
import Redis from 'ioredis';
import { AppConfig } from '../config/config.module';
import { redisOptions } from '../config/redis';

/**
 * One atomic step: blocked -> report; else INCR the window counter (TTL set on first hit) and open a block when it exceeds the limit.
 * Only the block semantics mirror @nestjs/throttler's in-memory service (while blocked, hits are not counted). The window itself is FIXED
 * (TTL set on the first hit), not sliding like the in-memory one, so a burst of up to 2x limit is possible across a window boundary.
 * Times are returned in whole seconds.
 */
const SCRIPT = `
local ttl, limit, block = tonumber(ARGV[1]), tonumber(ARGV[2]), tonumber(ARGV[3])
if block > 0 then
  local bttl = redis.call('PTTL', KEYS[2])
  if bttl > 0 then
    return {tonumber(redis.call('GET', KEYS[1]) or limit + 1), math.max(redis.call('PTTL', KEYS[1]), 0), 1, bttl}
  end
end
local hits = redis.call('INCR', KEYS[1])
if hits == 1 or redis.call('PTTL', KEYS[1]) < 0 then redis.call('PEXPIRE', KEYS[1], ttl) end
local expire = redis.call('PTTL', KEYS[1])
if hits > limit then
  if block > 0 then
    redis.call('SET', KEYS[2], '1', 'PX', block)
    return {hits, expire, 1, block}
  end
  return {hits, expire, 1, expire}
end
return {hits, expire, 0, 0}
`;

/** All-or-nothing multi-key budget: returns 0 and increments every key by its cost, or the 1-based index of the first key that would exceed its limit (nothing is incremented). */
const MULTI_SCRIPT = `
for i = 1, #KEYS do
  local cost, limit = tonumber(ARGV[3 * i]), tonumber(ARGV[3 * i - 1])
  if tonumber(redis.call('GET', KEYS[i]) or '0') + cost > limit then return i end
end
for i = 1, #KEYS do
  redis.call('INCRBY', KEYS[i], tonumber(ARGV[3 * i]))
  if redis.call('PTTL', KEYS[i]) < 0 then redis.call('PEXPIRE', KEYS[i], tonumber(ARGV[3 * i - 2])) end
end
return 0
`;
/** [key, ttlMs, limit, cost] */
export type BudgetEntry = readonly [key: string, ttlMs: number, limit: number, cost: number];

type ThrottlerStorageRecord = Awaited<ReturnType<ThrottlerStorage['increment']>>; // not exported by the package index
const OPEN: ThrottlerStorageRecord = { totalHits: 0, timeToExpire: 0, isBlocked: false, timeToBlockExpire: 0 };
const COMMAND_TIMEOUT_MS = 400;
const WARN_EVERY_MS = 60_000;

/** Throttler counters in the shared Redis, so the limit holds across API instances. Fails OPEN when Redis is unreachable. */
@Injectable()
export class RedisThrottlerStorage implements ThrottlerStorage, OnModuleDestroy {
  private readonly log = new Logger('Throttle');
  private readonly client: Redis;
  private readonly prefix: string;
  private lastWarn = 0;

  constructor(cfg: AppConfig) {
    this.prefix = `${cfg.queuePrefix}:throttle:`;
    this.client = new Redis({
      ...redisOptions(cfg.redis), lazyConnect: false, maxRetriesPerRequest: 1, connectTimeout: 1500,
      retryStrategy: (n) => Math.min(n * 500, 5000),
    });
    this.client.on('error', (e) => this.warn(e.message));
  }

  async increment(key: string, ttl: number, limit: number, blockDuration: number, throttlerName: string): Promise<ThrottlerStorageRecord> {
    // Hash tag {..}: both keys hash to one Redis Cluster slot, as the two-key script requires. The prefix stays outside it.
    const hitKey = `${this.prefix}{${throttlerName}:${key}}`;
    if (this.client.status !== 'ready') { this.warn(`client ${this.client.status}`); return OPEN; }
    try {
      const run = this.client.eval(SCRIPT, 2, hitKey, `${hitKey}:block`, ttl, limit, blockDuration) as Promise<number[]>;
      let timer: NodeJS.Timeout | undefined;
      const timeout = new Promise<never>((_, rej) => { timer = setTimeout(() => rej(new Error('redis command timed out')), COMMAND_TIMEOUT_MS); });
      const [totalHits, expireMs, blocked, blockMs] = await Promise.race([run, timeout]).finally(() => clearTimeout(timer));
      return { totalHits, timeToExpire: Math.ceil(expireMs / 1000), isBlocked: blocked === 1, timeToBlockExpire: blocked === 1 ? Math.ceil(blockMs / 1000) : 0 };
    } catch (e) {
      const err = e as Error;
      // A reply error (Lua bug, WRONGTYPE, OOM, READONLY, CROSSSLOT) means limiting is broken, not that Redis is away: never throttle the log.
      if (err.name === 'ReplyError') this.log.error(`Redis throttle storage rejected the command, rate limiting is NOT enforced: ${err.name}: ${err.message}`);
      else this.warn(err.message);
      return OPEN;
    }
  }

  /**
   * Atomically charge several budgets (one Redis round trip, one timeout). Returns 0 when all fit (and were charged), the 1-based
   * index of the first exhausted budget (nothing charged), or null when Redis is unavailable (fail OPEN: the caller falls back locally).
   */
  async consumeAll(entries: readonly BudgetEntry[], throttlerName: string): Promise<number | null> {
    // One hash tag for every key so the multi-key script stays in one Redis Cluster slot.
    const keys = entries.map(([k]) => `${this.prefix}{${throttlerName}}:${k}`);
    if (this.client.status !== 'ready') { this.warn(`client ${this.client.status}`); return null; }
    try {
      const args = entries.flatMap(([, ttl, limit, cost]) => [ttl, limit, cost]);
      const run = this.client.eval(MULTI_SCRIPT, keys.length, ...keys, ...args) as Promise<number>;
      let timer: NodeJS.Timeout | undefined;
      const timeout = new Promise<never>((_, rej) => { timer = setTimeout(() => rej(new Error('redis command timed out')), COMMAND_TIMEOUT_MS); });
      return Number(await Promise.race([run, timeout]).finally(() => clearTimeout(timer)));
    } catch (e) {
      const err = e as Error;
      if (err.name === 'ReplyError') this.log.error(`Redis throttle storage rejected the command, rate limiting is NOT enforced: ${err.name}: ${err.message}`);
      else this.warn(err.message);
      return null;
    }
  }

  private warn(reason: string) {
    const now = Date.now();
    if (now - this.lastWarn < WARN_EVERY_MS) return;
    this.lastWarn = now;
    this.log.warn(`Redis throttle storage unavailable (${reason}); rate limiting is not enforced until it recovers`);
  }

  async onModuleDestroy() {
    this.client.disconnect();
  }
}
