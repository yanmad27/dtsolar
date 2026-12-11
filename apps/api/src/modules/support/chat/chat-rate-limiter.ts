import { HttpException, HttpStatus, Inject, Injectable } from '@nestjs/common';
import { APP_ENV } from '../../../config/config.module';
import type { AppEnv } from '../../../config/env';

const HOUR_MS = 3_600_000;
export const CHAT_RATE_LIMIT_MESSAGE = 'Bạn đã gửi quá nhiều câu hỏi, vui lòng thử lại sau';

/** In-memory sliding window (1 h). Single API instance, same limitation as the auth throttle. */
@Injectable()
export class ChatRateLimiter {
  private readonly hits = new Map<string, number[]>();
  constructor(@Inject(APP_ENV) private readonly env: AppEnv) {}

  /** Throws 429 over any cap (user, org, global) BEFORE anything is recorded or any LLM is called; otherwise records one hit on all three. */
  consume(orgId: string, userId: string, now = Date.now()): void {
    const s = this.env.support;
    const keys: [string, number][] = [[`u:${orgId}:${userId}`, s.chatPerUserHour], [`o:${orgId}`, s.chatPerOrgHour], ['g', s.chatGlobalHour]];
    for (const [k, limit] of keys) if (this.count(k, now) >= limit) throw new HttpException(CHAT_RATE_LIMIT_MESSAGE, HttpStatus.TOO_MANY_REQUESTS);
    for (const [k] of keys) this.hits.get(k)!.push(now);
  }

  private count(key: string, now: number): number {
    const fresh = (this.hits.get(key) ?? []).filter((t) => now - t < HOUR_MS);
    this.hits.set(key, fresh);
    return fresh.length;
  }
}
