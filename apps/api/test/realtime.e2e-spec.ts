import 'reflect-metadata';
import type { INestApplication, INestApplicationContext } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { io, type Socket } from 'socket.io-client';
import { JwtService } from '@nestjs/jwt';
import { DataSource } from 'typeorm';
import { loadEnv } from '../src/config/env';
import { runSeed } from '../src/database/seeds/seed';
import { RealtimeEmitter, realtimeChannel, decodeBusMessage } from '../src/core/realtime';
import { RealtimeService } from '../src/realtime/realtime.service';
import Redis from 'ioredis';
import { readEnv } from '../src/config/env';
import { loginToken } from './helpers';

loadEnv();
let app: INestApplication;
let url: string;
let worker: INestApplicationContext;
const sockets: Socket[] = [];
const connect = (auth?: Record<string, unknown>) => {
  const s = io(`${url}/realtime`, { auth, transports: ['websocket'], reconnection: false });
  sockets.push(s);
  return s;
};
const outcome = (s: Socket) => new Promise<string>((res) => { s.on('connect', () => res('connected')); s.on('connect_error', (e) => res(`error:${e.message}`)); });

beforeAll(async () => {
  const { AppModule } = await import('../src/app.module');
  const { setupApp } = await import('../src/app.setup');
  app = (await Test.createTestingModule({ imports: [AppModule] }).compile()).createNestApplication();
  setupApp(app);
  await app.listen(0, '127.0.0.1');
  url = await app.getUrl().then((u) => u.replace('[::1]', '127.0.0.1'));
  await runSeed(app.get(DataSource));
  const { WorkerModule } = await import('../src/worker.module');
  worker = await NestFactory.createApplicationContext(WorkerModule, { logger: false });
});
afterAll(async () => {
  sockets.forEach((s) => s.close());
  await worker?.close();
  await app.close();
});

describe('socket.io /realtime', () => {
  it('rejects a handshake without a token or with a bad token', async () => {
    expect(await outcome(connect())).toBe('error:unauthorized');
    expect(await outcome(connect({ token: 'garbage' }))).toBe('error:unauthorized');
  });

  it('rejects a refresh token and a JWT without the access-token claims', async () => {
    const login = await fetch(`${url}/api/v1/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ organizationCode: 'DTSOLAR', email: 'admin@dtsolar.vn', password: 'demo123' }) });
    const refresh = /dt_refresh=([^;]+)|refresh[^=]*=([^;]+)/.exec(login.headers.get('set-cookie') ?? '');
    const rt = refresh?.[1] ?? refresh?.[2];
    expect(rt).toBeTruthy();
    expect(await outcome(connect({ token: rt }))).toBe('error:unauthorized');
    const jwt = app.get(JwtService);
    for (const claims of [{}, { sub: '1' }, { org: '1' }, { sub: '1', org: 'x', role: 'OWNER', perms: [] }, { sub: '1', org: '1' }]) {
      expect(await outcome(connect({ token: await jwt.signAsync(claims, { expiresIn: 60 }) }))).toBe('error:unauthorized');
    }
  });

  it('accepts a valid JWT and delivers org-room events only to that org', async () => {
    const a = await loginToken(app, 'DTSOLAR', 'admin@dtsolar.vn');
    const b = await loginToken(app, 'DEMO2', 'admin@demo2.vn');
    const sa = connect({ token: a });
    const sb = connect({ token: b });
    expect(await outcome(sa)).toBe('connected');
    expect(await outcome(sb)).toBe('connected');
    const gotA = new Promise((res) => sa.once('realtime.ping', res));
    let gotB = false;
    sb.on('realtime.ping', () => { gotB = true; });
    const orgA = (await app.get(DataSource).query("SELECT id FROM organizations WHERE code = 'DTSOLAR'"))[0].id as string;
    app.get(RealtimeService).emitToOrg(String(orgA), 'realtime.ping', { message: 'a' });
    expect(await gotA).toEqual({ message: 'a' });
    await new Promise((r) => setTimeout(r, 200));
    expect(gotB).toBe(false);
  });

  it('disconnects the socket when its JWT expires', async () => {
    const jwt = app.get(JwtService);
    const token = await jwt.signAsync({ sub: '1', org: '1', orgCode: 'DTSOLAR', role: 'OWNER', perms: [] }, { expiresIn: 2 });
    const s = connect({ token });
    expect(await outcome(s)).toBe('connected');
    const reason = await new Promise<string>((res) => s.on('disconnect', res));
    expect(reason).toBe('io server disconnect');
  });

  it('worker-originated events (Redis relay) reach only the target org, both ways', async () => {
    const a = await loginToken(app, 'DTSOLAR', 'admin@dtsolar.vn');
    const b = await loginToken(app, 'DEMO2', 'admin@demo2.vn');
    const sa = connect({ token: a });
    const sb = connect({ token: b });
    expect(await outcome(sa)).toBe('connected');
    expect(await outcome(sb)).toBe('connected');
    const ds = app.get(DataSource);
    const idOf = async (code: string) => String((await ds.query('SELECT id FROM organizations WHERE code = $1', [code]))[0].id);
    const [orgA, orgB] = [await idOf('DTSOLAR'), await idOf('DEMO2')];
    const seenA: unknown[] = [];
    const seenB: unknown[] = [];
    sa.on('realtime.ping', (m) => seenA.push(m));
    sb.on('realtime.ping', (m) => seenB.push(m));
    const emitter = worker.get(RealtimeEmitter); // the worker-side binding: Redis publish, no socket.io server in this process
    expect(emitter).not.toBeInstanceOf(RealtimeService);
    await emitter.emitToOrg(orgA, 'realtime.ping', { message: 'for-A' });
    await emitter.emitToOrg(orgB, 'realtime.ping', { message: 'for-B' });
    await new Promise((r) => setTimeout(r, 500));
    expect(seenA).toEqual([{ message: 'for-A' }]);
    expect(seenB).toEqual([{ message: 'for-B' }]);
    // malformed / non-decimal org ids on the bus are dropped, never broadcast
    const { redis, queuePrefix } = readEnv();
    const raw = new Redis({ host: redis.host, port: redis.port });
    await raw.publish(realtimeChannel(queuePrefix), '{not json');
    await raw.publish(realtimeChannel(queuePrefix), JSON.stringify({ organizationId: '*', event: 'realtime.ping', payload: { message: 'leak' } }));
    await raw.publish(realtimeChannel(queuePrefix), JSON.stringify({ organizationId: orgA, event: 'realtime.ping', payload: { message: 'ok' } }));
    await new Promise((r) => setTimeout(r, 500));
    raw.disconnect();
    expect(seenA).toHaveLength(2);
    expect(seenB).toHaveLength(1);
    expect(decodeBusMessage('{"organizationId":"1 OR 1","event":"x"}')).toBeNull();
    await expect(emitter.emitToOrg('1 OR 1', 'realtime.ping', {})).rejects.toThrow(/decimal/);
  });
});
