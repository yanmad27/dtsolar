import { HttpException, HttpStatus, Inject, Injectable } from '@nestjs/common';
import { APP_ENV } from '../../config/config.module';
import type { AppEnv } from '../../config/env';
import { RedisThrottlerStorage, type BudgetEntry } from '../../throttle/redis-throttler-storage';

export const BROWSER_TELEMETRY_RATE_MESSAGE = 'Gửi dữ liệu chẩn đoán quá nhiều, vui lòng thử lại sau';
const MINUTE = 60_000;
const DAY = 86_400_000;
const NAME = 'browser-telemetry';
const MAX_BUCKETS = 10_000;

/** Per-process token buckets, used only while Redis is unreachable (the storage fails open). All-or-nothing like the Redis script. */
class LocalBuckets {
  private readonly m = new Map<string, { tokens: number; at: number }>();
  private refill(key: string, limit: number, windowMs: number, now: number): { tokens: number; at: number } {
    let b = this.m.get(key);
    if (!b) {
      if (this.m.size >= MAX_BUCKETS) this.m.delete(this.m.keys().next().value as string);
      b = { tokens: limit, at: now };
    }
    b.tokens = Math.min(limit, b.tokens + ((now - b.at) / windowMs) * limit);
    b.at = now;
    this.m.delete(key); this.m.set(key, b);
    return b;
  }
  takeAll(entries: readonly BudgetEntry[], now: number): boolean {
    const buckets = entries.map(([k, ttl, limit]) => this.refill(k, limit, ttl, now));
    if (entries.some(([, , , cost], i) => buckets[i].tokens < cost)) return false;
    entries.forEach(([, , , cost], i) => { buckets[i].tokens -= cost; });
    return true;
  }
}

/**
 * Two charges per request, each atomic (one Lua script, nothing is counted when any budget is exhausted):
 * the REQUEST budget (guard, before body validation) and the EVENT budgets (user/org per minute, org per day, global per minute and per day).
 * When Redis is down the storage answers null and a local token bucket takes over.
 */
@Injectable()
export class BrowserTelemetryLimiter {
  private readonly local = new LocalBuckets();
  constructor(@Inject(APP_ENV) private readonly env: AppEnv, private readonly storage: RedisThrottlerStorage) {}

  consumeRequest(orgId: string, userId: string, now = Date.now()): Promise<void> {
    return this.charge([[`req:${orgId}:${userId}`, MINUTE, this.env.browserTelemetry.perUserRequestsPerMinute, 1]], now);
  }

  /** `cost` = events kept (at least 1: an empty batch is not free). */
  consumeEvents(orgId: string, userId: string, cost: number, now = Date.now()): Promise<void> {
    const c = this.env.browserTelemetry;
    const n = Math.max(1, cost);
    return this.charge([
      [`u:${orgId}:${userId}`, MINUTE, c.perUserPerMinute, n],
      [`o:${orgId}`, MINUTE, c.perOrgPerMinute, n],
      [`od:${orgId}`, DAY, c.perOrgPerDay, n],
      ['g:min', MINUTE, c.globalPerMinute, n],
      ['g:day', DAY, c.globalPerDay, n],
    ], now);
  }

  private async charge(entries: BudgetEntry[], now: number): Promise<void> {
    const r = await this.storage.consumeAll(entries, NAME);
    const over = r === null ? !this.local.takeAll(entries, now) : r !== 0;
    if (over) throw new HttpException(BROWSER_TELEMETRY_RATE_MESSAGE, HttpStatus.TOO_MANY_REQUESTS);
  }
}
