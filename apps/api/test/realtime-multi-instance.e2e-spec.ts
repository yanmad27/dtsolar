import 'reflect-metadata';
import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import { io, type Socket } from 'socket.io-client';
import Redis from 'ioredis';
import { JwtService } from '@nestjs/jwt';
import { loadEnv, readEnv } from '../src/config/env';
import { realtimeChannel } from '../src/core/realtime';

loadEnv();

async function boot(): Promise<{ app: INestApplication; url: string }> {
  const { AppModule } = await import('../src/app.module');
  const { setupApp } = await import('../src/app.setup');
  const app = (await Test.createTestingModule({ imports: [AppModule] }).compile()).createNestApplication();
  setupApp(app);
  await app.listen(0, '127.0.0.1');
  return { app, url: (await app.getUrl()).replace('[::1]', '127.0.0.1') };
}

describe('realtime across API instances (#17)', () => {
  const apps: INestApplication[] = [];
  const sockets: Socket[] = [];
  afterAll(async () => {
    sockets.forEach((s) => s.close());
    await Promise.all(apps.map((a) => a.close()));
  });

  it('delivers direct emits and worker-relayed events to sockets on the other instance, exactly once', async () => {
    const A = await boot();
    const B = await boot();
    apps.push(A.app, B.app);
    const { RealtimeService } = await import('../src/realtime/realtime.service');
    const token = await A.app.get(JwtService).signAsync({ sub: '1', org: '8888', orgCode: 'X', role: 'OWNER', perms: [] });
    const connect = async (url: string) => {
      const s = io(`${url}/realtime`, { auth: { token }, transports: ['websocket'], reconnection: false });
      sockets.push(s);
      await new Promise<void>((res, rej) => { s.on('connect', () => res()); s.on('connect_error', rej); });
      return s;
    };
    const sA = await connect(A.url);
    const sB = await connect(B.url);
    const gotA: unknown[] = [];
    const gotB: unknown[] = [];
    sA.on('realtime.ping', (m) => gotA.push(m));
    sB.on('realtime.ping', (m) => gotB.push(m));
    const settle = () => new Promise((r) => setTimeout(r, 600));

    // direct emit made inside instance A (e.g. tickets.service) reaches B's socket too
    A.app.get(RealtimeService).emitToOrg('8888', 'realtime.ping', { message: 'direct' } as never);
    await settle();
    expect(gotA).toEqual([{ message: 'direct' }]);
    expect(gotB).toEqual([{ message: 'direct' }]);

    // another tenant's room is not reached
    A.app.get(RealtimeService).emitToOrg('9999', 'realtime.ping', { message: 'other-org' } as never);
    await settle();
    expect(gotB).toHaveLength(1);

    // worker → Redis bus: every instance relays it; each socket must still see it exactly once
    gotA.length = 0; gotB.length = 0;
    const { redis, queuePrefix } = readEnv();
    const raw = new Redis({ host: redis.host, port: redis.port });
    await raw.publish(realtimeChannel(queuePrefix), JSON.stringify({ organizationId: '8888', event: 'realtime.ping', payload: { message: 'relayed' } }));
    await settle();
    raw.disconnect();
    expect(gotA).toEqual([{ message: 'relayed' }]);
    expect(gotB).toEqual([{ message: 'relayed' }]);
  }, 60_000);

  it('with Redis unreachable: emit does not throw or queue, local sockets still receive, shutdown is prompt', async () => {
    const saved = { host: process.env.REDIS_HOST, port: process.env.REDIS_PORT };
    process.env.REDIS_HOST = '127.0.0.1';
    process.env.REDIS_PORT = '1'; // nothing listens here
    try {
      const A = await boot();
      const { RealtimeService } = await import('../src/realtime/realtime.service');
      const token = await A.app.get(JwtService).signAsync({ sub: '1', org: '8888', orgCode: 'X', role: 'OWNER', perms: [] });
      const s = io(`${A.url}/realtime`, { auth: { token }, transports: ['websocket'], reconnection: false });
      await new Promise<void>((res, rej) => { s.on('connect', () => res()); s.on('connect_error', rej); });
      const got: unknown[] = [];
      s.on('realtime.ping', (m) => got.push(m));
      const t0 = Date.now();
      expect(() => A.app.get(RealtimeService).emitToOrg('8888', 'realtime.ping', { message: 'local' } as never)).not.toThrow();
      await new Promise((r) => setTimeout(r, 300));
      expect(got).toEqual([{ message: 'local' }]);
      s.close();
      await A.app.close();
      expect(Date.now() - t0).toBeLessThan(5000);
    } finally {
      process.env.REDIS_HOST = saved.host ?? '127.0.0.1';
      process.env.REDIS_PORT = saved.port ?? '6379';
    }
  }, 30_000);
});
