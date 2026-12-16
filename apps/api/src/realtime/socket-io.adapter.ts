import { Logger, type INestApplicationContext } from '@nestjs/common';
import { IoAdapter } from '@nestjs/platform-socket.io';
import { createAdapter } from '@socket.io/redis-adapter';
import Redis from 'ioredis';
import type { ServerOptions } from 'socket.io';
import { redisOptions } from '../config/redis';
import type { AppEnv } from '../config/env';

/**
 * Applies the same CORS allow-list as the REST API. With `redis` set, uses @socket.io/redis-adapter so a broadcast made on one
 * API instance (PM2 cluster / several containers) reaches the sockets connected to the others.
 * Never blocks boot: with Redis down the clients keep reconnecting in the background; local delivery keeps working
 * (the adapter delivers locally first, the cross-instance publish is best-effort and failures are only logged).
 */
export class AppIoAdapter extends IoAdapter {
  private readonly log = new Logger('RealtimeAdapter');
  private clients: Redis[] = [];
  private lastError?: string;
  constructor(app: INestApplicationContext, private readonly origins: string[], private readonly redis?: { cfg: AppEnv['redis']; prefix: string }) {
    super(app);
  }

  override createIOServer(port: number, options?: ServerOptions) {
    const server = super.createIOServer(port, { ...options, cors: { origin: this.origins, credentials: true } });
    if (this.redis) {
      const base = { ...redisOptions(this.redis.cfg), maxRetriesPerRequest: null, retryStrategy: (n: number) => Math.min(n * 500, 5000) };
      // pub: no offline queue, so a publish during an outage rejects at once (logged) instead of piling up and being flushed late.
      // sub: keeps the queue so the initial (p)subscribe is issued once Redis is reachable and re-issued after reconnects.
      const pub = new Redis({ ...base, enableOfflineQueue: false });
      const sub = new Redis(base);
      for (const c of [pub, sub]) c.on('error', (e) => {
        if (e.message !== this.lastError) this.log.error(`socket.io redis adapter cannot reach Redis (${e.message}); events reach only this instance's sockets until it reconnects`);
        this.lastError = e.message;
      });
      pub.on('ready', () => { this.lastError = undefined; });
      // The adapter fires publish/(p)subscribe without awaiting them: a rejection (Redis down, or the client closed on shutdown)
      // must never become an unhandled rejection that takes the process down.
      for (const c of [pub, sub]) for (const cmd of ['publish', 'subscribe', 'psubscribe', 'unsubscribe', 'punsubscribe'] as const) {
        const orig = (c[cmd] as (...a: unknown[]) => Promise<unknown>).bind(c);
        (c as unknown as Record<string, unknown>)[cmd] = (...a: unknown[]) => orig(...a).catch((e: Error) => { this.log.warn(`redis ${cmd} failed: ${e.message}`); return 0; });
      }
      this.clients.push(pub, sub);
      // @nestjs/platform-socket.io nests its own socket.io copy, so the Server types differ nominally; same API at runtime.
      server.adapter(createAdapter(pub, sub, { key: `${this.redis.prefix}:socket.io` }) as never);
    }
    return server;
  }

  override async close(server: Parameters<IoAdapter['close']>[0]) {
    await super.close(server);
    // Graceful quit lets in-flight unsubscribes finish; bounded so a dead Redis never hangs shutdown.
    await Promise.all(this.clients.map(async (c) => {
      let t: NodeJS.Timeout | undefined;
      await Promise.race([c.quit().catch(() => undefined), new Promise((r) => { t = setTimeout(r, 1000); })]);
      clearTimeout(t);
      c.disconnect();
    }));
    this.clients = [];
  }
}
