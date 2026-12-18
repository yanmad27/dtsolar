import { HttpException, HttpStatus, Inject, Injectable } from '@nestjs/common';
import { APP_ENV } from '../../config/config.module';
import type { AppEnv } from '../../config/env';
import { RedisThrottlerStorage } from '../../throttle/redis-throttler-storage';

export const BROWSER_TELEMETRY_RATE_MESSAGE = 'Gửi dữ liệu chẩn đoán quá nhiều, vui lòng thử lại sau';
const MINUTE = 60_000;
const DAY = 86_400_000;
const NAME = 'browser-telemetry';
const MAX_BUCKETS = 10_000;

/** Per-process token bucket, used only while Redis is unreachable (RedisThrottlerStorage fails open). */
class LocalBuckets {
  private readonly m = new Map<string, { tokens: number; at: number }>();
  take(key: string, cost: number, limit: number, windowMs: number, now: number): boolean {
    let b = this.m.get(key);
    if (!b) {
      if (this.m.size >= MAX_BUCKETS) this.m.delete(this.m.keys().next().value as string);
      b = { tokens: limit, at: now };
    }
    b.tokens = Math.min(limit, b.tokens + ((now - b.at) / windowMs) * limit);
    b.at = now;
    const ok = b.tokens >= cost;
    if (ok) b.tokens -= cost;
    this.m.delete(key); this.m.set(key, b);
    return ok;
  }
}

/**
 * Event-counted limits: per user and per org per minute, global per minute and per day. Order is user, org, global, so one noisy user
 * cannot burn the global budget with rejected requests. Counters live in the shared Redis; when it is down the storage answers
 * `totalHits: 0` (fail open) and a local token bucket takes over.
 */
@Injectable()
export class BrowserTelemetryLimiter {
  private readonly local = new LocalBuckets();
  constructor(@Inject(APP_ENV) private readonly env: AppEnv, private readonly storage: RedisThrottlerStorage) {}

  /** Throws 429 when any budget would be exceeded by `cost` events. */
  async consume(orgId: string, userId: string, cost: number, now = Date.now()): Promise<void> {
    if (cost <= 0) return;
    const c = this.env.browserTelemetry;
    const checks: [string, number, number][] = [
      [`u:${orgId}:${userId}`, c.perUserPerMinute, MINUTE],
      [`o:${orgId}`, c.perOrgPerMinute, MINUTE],
      ['g:min', c.globalPerMinute, MINUTE],
      ['g:day', c.globalPerDay, DAY],
    ];
    for (const [key, limit, ttl] of checks) {
      const r = await this.storage.increment(key, ttl, limit, 0, NAME, cost);
      const redisDown = r.totalHits === 0;
      const over = redisDown ? !this.local.take(key, cost, limit, ttl, now) : r.totalHits > limit;
      if (over) throw new HttpException(BROWSER_TELEMETRY_RATE_MESSAGE, HttpStatus.TOO_MANY_REQUESTS);
    }
  }
}
