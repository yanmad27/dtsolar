import { HttpException, HttpStatus, Inject, Injectable, Logger, type OnModuleDestroy } from '@nestjs/common';
import Redis from 'ioredis';
import { APP_ENV } from '../../../config/config.module';
import type { AppEnv } from '../../../config/env';
import { redisOptions } from '../../../config/redis';

const WINDOW_MS = 3_600_000;
const INFLIGHT_TTL_S = 60;
export const MAX_INFLIGHT_PER_USER = 2;
export const CHAT_RATE_LIMIT_MESSAGE = 'Bạn đã gửi quá nhiều câu hỏi, vui lòng thử lại sau';
/** INCR and make sure the key always has a TTL, atomically. */
export const WINDOW_LUA = `local n = redis.call('INCR', KEYS[1]) if redis.call('TTL', KEYS[1]) < 0 then redis.call('EXPIRE', KEYS[1], ARGV[1]) end return n`;
/** In-flight acquire: INCR, refresh TTL, undo and refuse above the limit. Returns 1 (acquired) or 0. */
export const ACQUIRE_LUA = `local n = redis.call('INCR', KEYS[1]) redis.call('PEXPIRE', KEYS[1], ARGV[1]) if n > tonumber(ARGV[2]) then redis.call('DECR', KEYS[1]) return 0 end return 1`;
/** In-flight release: DECR only when the key exists and is > 0 (never below 0, never recreates an expired key). */
export const RELEASE_LUA = `local v = tonumber(redis.call('GET', KEYS[1]) or '0') if v > 0 then return redis.call('DECR', KEYS[1]) end return 0`;
export type ChatQuota = 'ok' | 'canned';

/**
 * Redis-backed (shared by all PM2 cluster workers) fixed 1 h windows + a per-user in-flight guard.
 * Keys: `<queuePrefix>:support:chat:{u|o|g}:<id>:<window>`; all expire. Per-user/org over cap → 429; global over cap
 * or Redis unavailable → 'canned' (never silently fall through to the LLM, never lock every tenant out with a 429).
 */
@Injectable()
export class ChatRateLimiter implements OnModuleDestroy {
  private readonly log = new Logger(ChatRateLimiter.name);
  private conn?: Promise<Redis>;
  constructor(@Inject(APP_ENV) private readonly env: AppEnv) {}

  /** Connected client (awaits the first connect so commands do not hit a not-yet-writable stream). A failed connect is retried on the next call. */
  private client(): Promise<Redis> {
    if (!this.conn) {
      const r = new Redis({ ...redisOptions(this.env.redis), lazyConnect: true, maxRetriesPerRequest: 1, enableOfflineQueue: false, connectTimeout: 2000, retryStrategy: () => null });
      r.on('error', () => undefined);
      const p: Promise<Redis> = r.connect().then(() => r, (e: unknown) => { r.disconnect(); if (this.conn === p) this.conn = undefined; throw e; });
      // A post-connect drop (retryStrategy is null) must not leave a dead client cached: the next call reconnects.
      const drop = (): void => { if (this.conn === p) this.conn = undefined; };
      r.on('close', drop); r.on('end', drop);
      this.conn = p;
    }
    return this.conn;
  }
  private key(...parts: string[]): string { return [this.env.queuePrefix, 'support', 'chat', ...parts].join(':'); }

  async consume(orgId: string, userId: string, now = Date.now()): Promise<ChatQuota> {
    const s = this.env.support;
    const w = Math.floor(now / WINDOW_MS);
    const hit = async (k: string): Promise<number> => {
      const r = await this.client();
      return Number(await r.eval(WINDOW_LUA, 1, k, Math.ceil(WINDOW_MS / 1000) + 60));
    };
    try {
      if ((await hit(this.key('u', `${orgId}-${userId}`, String(w)))) > s.chatPerUserHour) throw new HttpException(CHAT_RATE_LIMIT_MESSAGE, HttpStatus.TOO_MANY_REQUESTS);
      if ((await hit(this.key('o', orgId, String(w)))) > s.chatPerOrgHour) throw new HttpException(CHAT_RATE_LIMIT_MESSAGE, HttpStatus.TOO_MANY_REQUESTS);
      return (await hit(this.key('g', 'all', String(w)))) > s.chatGlobalHour ? 'canned' : 'ok';
    } catch (e) {
      if (e instanceof HttpException) throw e;
      this.log.warn(`chat limiter unavailable (${(e as Error).name}); answering canned`);
      return 'canned';
    }
  }

  /** Per-user concurrent chats; throws 429 over MAX_INFLIGHT_PER_USER. Returns a release fn (idempotent). Redis down → no guard. */
  async acquire(orgId: string, userId: string): Promise<() => Promise<void>> {
    const k = this.key('i', `${orgId}-${userId}`);
    let ok: boolean;
    try {
      ok = Number(await (await this.client()).eval(ACQUIRE_LUA, 1, k, INFLIGHT_TTL_S * 1000, MAX_INFLIGHT_PER_USER)) === 1;
    } catch { return async () => undefined; }
    if (!ok) throw new HttpException(CHAT_RATE_LIMIT_MESSAGE, HttpStatus.TOO_MANY_REQUESTS);
    let released = false;
    return async (): Promise<void> => {
      if (released) return;
      released = true;
      try { await (await this.client()).eval(RELEASE_LUA, 1, k); } catch { /* TTL cleans up */ }
    };
  }

  async onModuleDestroy(): Promise<void> { await this.conn?.then((r) => r.quit(), () => undefined).catch(() => undefined); }
}
