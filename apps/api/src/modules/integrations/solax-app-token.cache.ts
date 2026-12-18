import { createCipheriv, createDecipheriv, createHmac, randomBytes } from 'node:crypto';
import { Logger } from '@nestjs/common';
import Redis from 'ioredis';
import type { AppEnv } from '../../config/env';
import { redisOptions } from '../../config/redis';
import { VendorError } from './vendor-http';

const DAY = 86_400_000;
const LOCK_MS = 30_000;
const WAIT_MS = 15_000;
const POLL_MS = 250;
const log = new Logger('SolaxAppToken');

export interface MintedToken { accessToken: string; expiresAt: string }
/** What solaxPull needs. `undefined` = shared cache unavailable -> caller falls back to the per-connection token. */
export interface AppTokenSource {
  obtain(mint: () => Promise<MintedToken>, now: () => number): Promise<string | undefined>;
  /** Re-mint only if `failed` is still the cached token (compare-and-swap); otherwise return the already-replaced token. */
  replace(failed: string, mint: () => Promise<MintedToken>, now: () => number): Promise<string | undefined>;
}
/** Minimal key-value surface (Redis in production, a fake in tests). Every method may throw when Redis is down. */
export interface TokenKv {
  get(key: string): Promise<string | null>;
  set(key: string, value: string, pxMs: number): Promise<void>;
  setNx(key: string, value: string, pxMs: number): Promise<boolean>;
  delIfEquals(key: string, value: string): Promise<void>;
}
class KvDown extends Error {}

const DEL_IF_EQUALS = 'if redis.call("get", KEYS[1]) == ARGV[1] then return redis.call("del", KEYS[1]) else return 0 end';
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** One shared SolaX app token per (clientId, region), AES-256-GCM sealed with an AAD that is not tied to any site. Tokens and secrets are never logged. */
export class SolaxAppTokenStore {
  constructor(private readonly kv: TokenKv, private readonly prefix: string, private readonly keyHex: string | undefined) {}

  /** The key and AAD derive from the client secret too (HMAC under the integrations key): a connection that merely knows the clientId can never read or overwrite another app's entry. */
  source(clientId: string, clientSecret: string, region: string): AppTokenSource | undefined {
    if (!this.keyHex) return undefined;
    const secret = Buffer.from(this.keyHex, 'hex');
    const hash = createHmac('sha256', secret).update(JSON.stringify([clientId, region, clientSecret])).digest('hex');
    return new Source(this.kv, `${this.prefix}:solax:app-token:${hash}`, `solax-app-token:${hash}`, secret);
  }
}

class Source implements AppTokenSource {
  constructor(private readonly kv: TokenKv, private readonly key: string, private readonly aad: string, private readonly secret: Buffer) {}

  private seal(t: MintedToken): string {
    const iv = randomBytes(12); const c = createCipheriv('aes-256-gcm', this.secret, iv); c.setAAD(Buffer.from(this.aad));
    const body = Buffer.concat([c.update(JSON.stringify({ t: t.accessToken, e: t.expiresAt }), 'utf8'), c.final()]);
    return ['v1', iv.toString('base64'), c.getAuthTag().toString('base64'), body.toString('base64')].join('.');
  }
  private open(v: string): MintedToken | null {
    try {
      const [ver, iv, tag, body] = v.split('.'); if (ver !== 'v1') return null;
      const d = createDecipheriv('aes-256-gcm', this.secret, Buffer.from(iv, 'base64')); d.setAAD(Buffer.from(this.aad)); d.setAuthTag(Buffer.from(tag, 'base64'));
      const j = JSON.parse(Buffer.concat([d.update(Buffer.from(body, 'base64')), d.final()]).toString('utf8')) as { t?: unknown; e?: unknown };
      return typeof j.t === 'string' && j.t && typeof j.e === 'string' ? { accessToken: j.t, expiresAt: j.e } : null;
    } catch { return null; } // undecryptable (rotated key / corrupt) = cache miss
  }
  private async read(): Promise<MintedToken | null> {
    const v = await this.guard(() => this.kv.get(this.key));
    return v ? this.open(v) : null;
  }
  private async guard<T>(fn: () => Promise<T>): Promise<T> { try { return await fn(); } catch { throw new KvDown(); } }
  private fresh(t: MintedToken | null, now: () => number): t is MintedToken { return !!t && Date.parse(t.expiresAt) - now() > DAY; }

  /** Run `fn` while holding the single-flight lock; wait (bounded) for another holder, re-checking `done` each poll. */
  private async locked(done: () => Promise<string | undefined>, fn: () => Promise<string>): Promise<string | undefined> {
    const lockKey = `${this.key}:lock`; const owner = randomBytes(16).toString('hex');
    const give = Date.now() + WAIT_MS;
    for (;;) {
      if (await this.guard(() => this.kv.setNx(lockKey, owner, LOCK_MS))) {
        try {
          const early = await done(); if (early) return early; // another holder finished while we waited
          return await fn();
        } finally { await this.kv.delIfEquals(lockKey, owner).catch(() => undefined); }
      }
      const early = await done(); if (early) return early;
      if (Date.now() > give) throw new VendorError('SolaX đang làm mới token ứng dụng, sẽ thử lại sau', 60);
      await sleep(POLL_MS);
    }
  }

  private async store(m: MintedToken, now: () => number): Promise<void> {
    const ttl = Math.max(1000, Date.parse(m.expiresAt) - now());
    await this.guard(() => this.kv.set(this.key, this.seal(m), ttl)); // a failed SET must not be silent: the caller falls back and persists the token it actually uses
  }

  async obtain(mint: () => Promise<MintedToken>, now: () => number): Promise<string | undefined> {
    try {
      const cur = await this.read(); if (this.fresh(cur, now)) return cur.accessToken;
      return await this.locked(async () => { const c = await this.read(); return this.fresh(c, now) ? c.accessToken : undefined; },
        async () => { const m = await mint(); await this.store(m, now); return m.accessToken; });
    } catch (e) { if (e instanceof KvDown) { log.warn('Redis unavailable for SolaX app token; using per-connection token'); return undefined; } throw e; }
  }

  async replace(failed: string, mint: () => Promise<MintedToken>, now: () => number): Promise<string | undefined> {
    const replaced = async () => { const c = await this.read(); return c && c.accessToken !== failed && Date.parse(c.expiresAt) > now() ? c.accessToken : undefined; };
    try {
      const early = await replaced(); if (early) return early;
      return await this.locked(replaced, async () => { const m = await mint(); await this.store(m, now); return m.accessToken; });
    } catch (e) { if (e instanceof KvDown) { log.warn('Redis unavailable for SolaX app token; using per-connection token'); return undefined; } throw e; }
  }
}

/** Redis-backed store; created by NativeAdapters (no separate Nest provider). */
export class SolaxAppTokenCache {
  private conn?: Promise<Redis>;
  private readonly store: SolaxAppTokenStore;
  constructor(private readonly env: AppEnv) {
    this.store = new SolaxAppTokenStore({
      get: async (k) => (await this.client()).get(k),
      set: async (k, v, px) => { await (await this.client()).set(k, v, 'PX', px); },
      setNx: async (k, v, px) => (await (await this.client()).set(k, v, 'PX', px, 'NX')) === 'OK',
      delIfEquals: async (k, v) => { await (await this.client()).eval(DEL_IF_EQUALS, 1, k, v); },
    }, env.queuePrefix, env.integrationsKey);
  }
  source(clientId: string, clientSecret: string, region: string): AppTokenSource | undefined { return this.store.source(clientId, clientSecret, region); }

  private client(): Promise<Redis> {
    if (!this.conn) {
      const r = new Redis({ ...redisOptions(this.env.redis), lazyConnect: true, maxRetriesPerRequest: 1, enableOfflineQueue: false, connectTimeout: 2000, retryStrategy: () => null });
      r.on('error', () => undefined);
      const p: Promise<Redis> = r.connect().then(() => r, (e: unknown) => { r.disconnect(); if (this.conn === p) this.conn = undefined; throw e; });
      const drop = (): void => { if (this.conn === p) this.conn = undefined; };
      r.on('close', drop); r.on('end', drop);
      this.conn = p;
    }
    return this.conn;
  }
  async close(): Promise<void> { await this.conn?.then((r) => r.quit(), () => undefined).catch(() => undefined); }
}
