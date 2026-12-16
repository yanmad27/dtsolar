import 'reflect-metadata';
import { Logger, type INestApplication } from '@nestjs/common';
import Redis from 'ioredis';
import { redisOptions } from '../src/config/redis';
import { RedisThrottlerStorage } from '../src/throttle/redis-throttler-storage';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { setupApp } from '../src/app.setup';
import { loadEnv, readEnv } from '../src/config/env';

async function makeApp(trustProxy: string, prefix?: string): Promise<INestApplication> {
  loadEnv();
  process.env.AUTH_THROTTLE_LIMIT = '3';
  process.env.TRUST_PROXY = trustProxy;
  process.env.QUEUE_PREFIX = prefix ?? `jest-thr-${process.pid}-${Math.random().toString(36).slice(2, 8)}`; // fresh Redis bucket per app (counters outlive the app)
  const app = (await Test.createTestingModule({ imports: [AppModule] }).compile()).createNestApplication();
  setupApp(app);
  await app.init();
  await app.listen(0, '127.0.0.1'); // #112: loopback-only, see test/env.ts
  return app;
}
const bad = (app: INestApplication, xff?: string) => {
  const r = request(app.getHttpServer()).post('/api/v1/auth/login');
  if (xff) r.set('X-Forwarded-For', xff);
  return r.send({ organizationCode: 'DTSOLAR', email: 'admin@dtsolar.vn', password: 'sai' }).then((x) => x.status);
};

describe('auth throttling', () => {
  it('returns 429 after the per-minute limit on login; other routes unaffected', async () => {
    const app = await makeApp('');
    try {
      const codes: number[] = [];
      for (let i = 0; i < 5; i++) codes.push(await bad(app));
      expect(codes).toEqual([401, 401, 401, 429, 429]);
      await request(app.getHttpServer()).get('/api/v1/health').expect(200);
    } finally { await app.close(); }
  });

  it('without TRUST_PROXY, X-Forwarded-For is ignored (one shared bucket)', async () => {
    const app = await makeApp('');
    try {
      const codes: number[] = [];
      for (let i = 0; i < 5; i++) codes.push(await bad(app, `10.0.0.${i}`));
      expect(codes).toEqual([401, 401, 401, 429, 429]);
    } finally { await app.close(); }
  });

  it('with TRUST_PROXY=loopback, different client IPs get independent buckets', async () => {
    const app = await makeApp('loopback');
    try {
      const a: number[] = [];
      for (let i = 0; i < 4; i++) a.push(await bad(app, '203.0.113.1'));
      expect(a).toEqual([401, 401, 401, 429]);
      expect(await bad(app, '203.0.113.2')).toBe(401);
    } finally { await app.close(); }
  });

  it('signup is throttled like login', async () => {
    const app = await makeApp('');
    try {
      const codes: number[] = [];
      for (let i = 0; i < 5; i++) {
        const r = await request(app.getHttpServer()).post('/api/v1/auth/signup').send({ organizationCode: 'x' });
        codes.push(r.status);
      }
      expect(codes).toEqual([400, 400, 400, 429, 429]);
    } finally { await app.close(); }
  });

  it('refresh has its own, higher limit: 15 rotating refreshes succeed while login stays throttled at 3', async () => {
    const app = await makeApp('');
    try {
      const agent = request.agent(app.getHttpServer());
      await agent.post('/api/v1/auth/login').send({ organizationCode: 'DTSOLAR', email: 'admin@dtsolar.vn', password: 'demo123' }).expect(200);
      for (let i = 0; i < 15; i++) await agent.post('/api/v1/auth/refresh').expect(200);
      expect([await bad(app), await bad(app), await bad(app)]).toEqual([401, 401, 429]); // 1 good + 2 bad used the bucket of 3
    } finally { await app.close(); }
  });

  it('AUTH_REFRESH_THROTTLE_LIMIT defaults to 60 and is validated', () => {
    const base = { ...process.env } as never;
    delete (base as Record<string, unknown>).AUTH_REFRESH_THROTTLE_LIMIT;
    expect(readEnv(base).refreshThrottleLimit).toBe(60);
    expect(readEnv({ ...(base as object), AUTH_REFRESH_THROTTLE_LIMIT: '7' } as never).refreshThrottleLimit).toBe(7);
    expect(() => readEnv({ ...(base as object), AUTH_REFRESH_THROTTLE_LIMIT: '0' } as never)).toThrow(/AUTH_REFRESH_THROTTLE_LIMIT/);
  });
});

describe('Redis-backed throttle (#13)', () => {
  it('two app instances share one bucket: hits on A count against B', async () => {
    const prefix = `jest-thr-shared-${process.pid}-${Math.random().toString(36).slice(2, 8)}`;
    const a = await makeApp('', prefix);
    const b = await makeApp('', prefix);
    try {
      expect([await bad(a), await bad(b), await bad(a)]).toEqual([401, 401, 401]);
      expect(await bad(b)).toBe(429);
      expect(await bad(a)).toBe(429);
    } finally { await a.close(); await b.close(); }
  });

  it('a different QUEUE_PREFIX is a different bucket (two deployments on one Redis do not collide)', async () => {
    const a = await makeApp('');
    const b = await makeApp('');
    try {
      for (let i = 0; i < 3; i++) await bad(a);
      expect(await bad(a)).toBe(429);
      expect(await bad(b)).toBe(401);
    } finally { await a.close(); await b.close(); }
  });

  it('fails open with a warning when Redis is unreachable: the API boots and login still works', async () => {
    const realPort = process.env.REDIS_PORT;
    process.env.REDIS_PORT = '1';
    const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    let app: INestApplication | undefined;
    try {
      app = await makeApp('');
      for (let i = 0; i < 5; i++) { // more than the limit of 3: never throttled while Redis is down
        await request(app.getHttpServer()).post('/api/v1/auth/login').send({ organizationCode: 'DTSOLAR', email: 'admin@dtsolar.vn', password: 'demo123' }).expect(200);
      }
      const msgs = warn.mock.calls.map((c) => String(c[0]));
      expect(msgs.filter((m) => m.includes('throttle storage unavailable')).length).toBe(1); // rate-limited to one line
      expect(msgs.join('\n')).not.toMatch(/demo123/);
    } finally {
      await app?.close();
      warn.mockRestore();
      if (realPort === undefined) delete process.env.REDIS_PORT; else process.env.REDIS_PORT = realPort;
    }
  });

  it('uses a cluster-safe hash-tag key under the QUEUE_PREFIX, one slot for hit and block keys', async () => {
    loadEnv();
    const cfg = { ...readEnv(), queuePrefix: `jest-thr-key-${process.pid}-${Math.random().toString(36).slice(2, 8)}` };
    const storage = new RedisThrottlerStorage(cfg as never);
    const redis = new Redis(redisOptions(cfg.redis));
    try {
      await new Promise((r) => setTimeout(r, 300)); // let the storage client reach 'ready'
      expect((await storage.increment('abc', 60_000, 1, 60_000, 'default')).isBlocked).toBe(false);
      expect((await storage.increment('abc', 60_000, 1, 60_000, 'default')).isBlocked).toBe(true);
      expect((await redis.keys(`${cfg.queuePrefix}:throttle:*`)).sort()).toEqual([
        `${cfg.queuePrefix}:throttle:{default:abc}`, `${cfg.queuePrefix}:throttle:{default:abc}:block`,
      ]);
    } finally { redis.disconnect(); await storage.onModuleDestroy(); }
  });

  it('an unready client returns the open record immediately (no 400 ms wait) and a reply error logs at error level every time', async () => {
    loadEnv();
    const down = new RedisThrottlerStorage({ ...readEnv(), redis: { ...readEnv().redis, port: 1 } } as never);
    const err = jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    try {
      const t0 = Date.now();
      expect((await down.increment('k', 60_000, 1, 60_000, 'default')).isBlocked).toBe(false);
      expect(Date.now() - t0).toBeLessThan(100);

      const cfg = { ...readEnv(), queuePrefix: `jest-thr-err-${process.pid}-${Math.random().toString(36).slice(2, 8)}` };
      const up = new RedisThrottlerStorage(cfg as never);
      const redis = new Redis(redisOptions(cfg.redis));
      try {
        await new Promise((r) => setTimeout(r, 300));
        await redis.set(`${cfg.queuePrefix}:throttle:{default:k}`, 'x'); // INCR on a non-number -> ReplyError
        for (let i = 0; i < 2; i++) expect((await up.increment('k', 60_000, 1, 60_000, 'default')).isBlocked).toBe(false);
        expect(err).toHaveBeenCalledTimes(2);
        expect(String(err.mock.calls[0][0])).toMatch(/ReplyError/);
        expect(String(err.mock.calls[0][0])).not.toContain(cfg.queuePrefix);
        await redis.del(`${cfg.queuePrefix}:throttle:{default:k}`);
      } finally { redis.disconnect(); await up.onModuleDestroy(); }
    } finally { err.mockRestore(); warn.mockRestore(); await down.onModuleDestroy(); }
  });
});
