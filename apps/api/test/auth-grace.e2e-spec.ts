import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { createHash } from 'node:crypto';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module';
import { setupApp } from '../src/app.setup';
import { loadEnv, readEnv } from '../src/config/env';
import { runSeed } from '../src/database/seeds/seed';

loadEnv();

const cookieOf = (res: request.Response): string => {
  const raw = ([] as string[]).concat(res.headers['set-cookie'] ?? []).find((c) => c.startsWith('dt_refresh='));
  if (!raw) throw new Error('no dt_refresh cookie');
  return raw.split(';')[0];
};

async function boot(grace: string) {
  process.env.AUTH_REFRESH_GRACE_SECONDS = grace;
  process.env.AUTH_REFRESH_THROTTLE_LIMIT = '100000';
  const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
  const app: INestApplication = mod.createNestApplication();
  setupApp(app);
  await app.init();
  await app.listen(0, '127.0.0.1'); // #112: loopback-only, see test/env.ts
  await runSeed(app.get(DataSource));
  const http = request(app.getHttpServer());
  const login = async () =>
    cookieOf(await http.post('/api/v1/auth/login').send({ organizationCode: 'DTSOLAR', email: 'admin@dtsolar.vn', password: 'demo123' }).expect(200));
  const ds = app.get(DataSource);
  const refresh = (c: string) => http.post('/api/v1/auth/refresh').set('Cookie', c);
  return { app, http, login, refresh, ds };
}

describe('AUTH_REFRESH_GRACE_SECONDS env', () => {
  it('defaults to 15, accepts 0-60, rejects the rest', () => {
    const base = { ...process.env } as Record<string, string | undefined>;
    delete base.AUTH_REFRESH_GRACE_SECONDS;
    expect(readEnv(base as never).refreshGraceSeconds).toBe(15);
    for (const [v, n] of [['0', 0], ['60', 60], ['7', 7]] as const) {
      expect(readEnv({ ...base, AUTH_REFRESH_GRACE_SECONDS: v } as never).refreshGraceSeconds).toBe(n);
    }
    for (const v of ['61', '-1', '1.5', 'abc']) {
      expect(() => readEnv({ ...base, AUTH_REFRESH_GRACE_SECONDS: v } as never)).toThrow(/AUTH_REFRESH_GRACE_SECONDS/);
    }
  });
});

describe('refresh grace window (1 s)', () => {
  let t: Awaited<ReturnType<typeof boot>>;
  beforeAll(async () => { t = await boot('1'); });
  afterAll(async () => { await t.app.close(); });

  it('previous token inside the window -> 200 with a new pair; the result rotates normally (b)', async () => {
    const a = await t.login();
    const b = cookieOf(await t.refresh(a).expect(200)); // browser never stores b
    const r = await t.refresh(a).expect(200); // reload sends a again: grace
    const c = cookieOf(r);
    expect(r.body.accessToken).toEqual(expect.any(String));
    expect(c).not.toBe(a);
    expect(c).not.toBe(b);
    const d = cookieOf(await t.refresh(c).expect(200));
    expect(d).not.toBe(c);
    await t.refresh(d).expect(200);
  });

  it('grace hit, then the original token again (two generations back) -> family revoked (a)', async () => {
    const a = await t.login();
    await t.refresh(a).expect(200);
    const c = cookieOf(await t.refresh(a).expect(200));
    await t.refresh(a).expect(401);
    await t.refresh(c).expect(401);
  });

  it('previous token reused after its successor was already used -> family revoked', async () => {
    const a = await t.login();
    const b = cookieOf(await t.refresh(a).expect(200));
    const c = cookieOf(await t.refresh(b).expect(200));
    const d = cookieOf(await t.refresh(c).expect(200));
    await t.refresh(c).expect(200); // c is the immediate previous of live d: graced (d retired, e issued)
    await t.refresh(b).expect(401); // b is two back
    await t.refresh(d).expect(401);
  });

  it('two generations back -> 401 and family revoked', async () => {
    const a = await t.login();
    const b = cookieOf(await t.refresh(a).expect(200));
    const c = cookieOf(await t.refresh(b).expect(200));
    await t.refresh(a).expect(401);
    await t.refresh(c).expect(401);
  });

  it('previous token outside the window -> 401 and family revoked', async () => {
    const a = await t.login();
    const b = cookieOf(await t.refresh(a).expect(200));
    await new Promise((r) => setTimeout(r, 1300));
    await t.refresh(a).expect(401);
    await t.refresh(b).expect(401);
  });

  it('logged-out family + previous token -> 401, no new pair (d)', async () => {
    const a = await t.login();
    const b = cookieOf(await t.refresh(a).expect(200));
    await t.http.post('/api/v1/auth/logout').set('Cookie', b).expect(204);
    const r = await t.refresh(a).expect(401);
    expect(([] as string[]).concat(r.headers['set-cookie'] ?? []).some((c) => /^dt_refresh=[^;]+/.test(c) && !/Max-Age=0|Expires=Thu, 01 Jan 1970/i.test(c))).toBe(false);
    expect(r.body.accessToken).toBeUndefined();
  });
});

describe('refresh grace: concurrency and edges (default window)', () => {
  let t: Awaited<ReturnType<typeof boot>>;
  beforeAll(async () => { t = await boot('15'); });
  afterAll(async () => { await t.app.close(); });

  const live = async (cookie: string): Promise<number> => {
    const hash = createHash('sha256').update(cookie.slice('dt_refresh='.length)).digest('hex');
    const r = await t.ds.query(
      'SELECT COUNT(*) AS n FROM refresh_tokens WHERE revoked_at IS NULL AND family_id = (SELECT family_id FROM refresh_tokens WHERE token_hash = $1)', [hash]);
    return Number(r[0].n);
  };
  const dtsolarLive = async (): Promise<number> => Number((await t.ds.query(
    `SELECT COUNT(*) AS n FROM refresh_tokens t JOIN refresh_token_families f ON f.id = t.family_id
     WHERE f.revoked_at IS NOT NULL AND t.revoked_at IS NULL`))[0].n);

  it('sequential rotations leave exactly one unrevoked token (c)', async () => {
    let c = await t.login();
    for (let i = 0; i < 4; i++) c = cookieOf(await t.refresh(c).expect(200));
    expect(await live(c)).toBe(1);
  });

  it('concurrent same-token refreshes: at least one 200, at most one unrevoked token afterwards (a)', async () => {
    for (let i = 0; i < 8; i++) {
      const a = await t.login();
      await t.refresh(a).expect(200); // a is now the previous token
      const res = await Promise.all([1, 2, 3].map(() => t.refresh(a).then((x) => x)));
      const ok = res.filter((r) => r.status === 200);
      expect(ok.length).toBeGreaterThanOrEqual(1);
      expect(await live(a)).toBeLessThanOrEqual(1);
      expect(await dtsolarLive()).toBe(0);
    }
  });

  it('concurrent refresh + logout: nothing survives the logout (b)', async () => {
    for (let i = 0; i < 8; i++) {
      const a = await t.login();
      const b = cookieOf(await t.refresh(a).expect(200));
      const [r1, l1, r2, l2] = await Promise.all([
        t.refresh(a).then((x) => x), t.http.post('/api/v1/auth/logout').set('Cookie', b).then((x) => x),
        t.refresh(b).then((x) => x), t.http.post('/api/v1/auth/logout').set('Cookie', a).then((x) => x),
      ]);
      expect(l1.status).toBe(204);
      expect(l2.status).toBe(204);
      const returned = [r1, r2].filter((r) => r.status === 200).map(cookieOf); // a 200 without a cookie throws
      expect(await live(a)).toBe(0);
      expect(await dtsolarLive()).toBe(0);
      for (const f of returned) await t.refresh(f).expect(401);
    }
  });

  it('grace refresh completes, then logout: the token grace returned is dead (b, controlled)', async () => {
    const a = await t.login();
    await t.refresh(a).expect(200);
    const c = cookieOf(await t.refresh(a).expect(200)); // grace hit
    expect(await live(c)).toBe(1);
    await t.http.post('/api/v1/auth/logout').set('Cookie', c).expect(204);
    expect(await live(c)).toBe(0);
    await t.refresh(c).expect(401);
    await t.refresh(a).expect(401);
  });

  it('two concurrent uses of the current (live) token: both succeed, one live token remains', async () => {
    for (let i = 0; i < 6; i++) {
      const a = await t.login();
      const res = await Promise.all([t.refresh(a).then((x) => x), t.refresh(a).then((x) => x)]);
      expect(res.map((r) => r.status)).toEqual([200, 200]);
      const cookies = res.map(cookieOf);
      expect(await live(a)).toBe(1);
      expect(await dtsolarLive()).toBe(0);
      expect(cookies[0]).not.toBe(cookies[1]);
    }
  });

  it('user deactivated, previous token inside the window -> 401 and family revoked', async () => {
    const a = await t.login();
    const b = cookieOf(await t.refresh(a).expect(200));
    const where = "email = 'admin@dtsolar.vn' AND organization_id = (SELECT id FROM organizations WHERE code = 'DTSOLAR')";
    const orig = (await t.ds.query(`SELECT is_active FROM users WHERE ${where}`))[0].is_active;
    await t.ds.query(`UPDATE users SET is_active = false WHERE ${where}`);
    try {
      await t.refresh(a).expect(401);
    } finally {
      await t.ds.query(`UPDATE users SET is_active = $1 WHERE ${where}`, [orig]);
    }
    await t.refresh(b).expect(401);
    expect(await live(a)).toBe(0);
  });

  it('previous token past its expiresAt -> 401', async () => {
    const a = await t.login();
    const b = cookieOf(await t.refresh(a).expect(200));
    const hash = createHash('sha256').update(a.slice('dt_refresh='.length)).digest('hex');
    await t.ds.query('UPDATE refresh_tokens SET expires_at = $1 WHERE token_hash = $2', [new Date(Date.now() - 1000), hash]);
    await t.refresh(a).expect(401);
    await t.refresh(b).expect(401);
  });
});

describe('refresh grace disabled (0)', () => {
  let t: Awaited<ReturnType<typeof boot>>;
  beforeAll(async () => { t = await boot('0'); });
  afterAll(async () => { await t.app.close(); });

  it('previous token revokes the family as before (c)', async () => {
    const a = await t.login();
    const b = cookieOf(await t.refresh(a).expect(200));
    await t.refresh(a).expect(401);
    await t.refresh(b).expect(401);
  });
});
