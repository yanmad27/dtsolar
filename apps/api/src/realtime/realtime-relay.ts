import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import Redis from 'ioredis';
import { AppConfig } from '../config/config.module';
import { redisOptions } from '../config/redis';
import { decodeBusMessage, realtimeChannel } from '../core/realtime';
import { RealtimeService } from './realtime.service';

/**
 * API process: relays worker-published events (Redis pub/sub) into the `org:<id>` room.
 * Never blocks boot: with Redis down the API starts, logs the problem, keeps reconnecting in the background and
 * re-subscribes on reconnect (ioredis `autoResubscribe`, default on). `state()` feeds the health endpoint.
 */
@Injectable()
export class RealtimeRelay implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger('RealtimeRelay');
  private sub?: Redis;
  private subscribedOnce = false;
  private lastError?: string;
  constructor(private readonly cfg: AppConfig, private readonly realtime: RealtimeService) {}

  onModuleInit() {
    const sub = new Redis({ ...redisOptions(this.cfg.redis), maxRetriesPerRequest: null, retryStrategy: (n) => Math.min(n * 500, 5000) });
    this.sub = sub;
    sub.on('error', (e) => {
      // one line per distinct error, not one per retry
      if (e.message !== this.lastError) this.log.error(`realtime relay cannot reach Redis (${e.message}); worker events are not delivered until it reconnects`);
      this.lastError = e.message;
    });
    sub.on('ready', () => {
      this.log.log('redis connected');
      this.lastError = undefined;
    });
    sub.on('message', (_channel, raw) => this.deliver(raw));
    // Not awaited: the command is queued until Redis is reachable, then ioredis re-issues it after every reconnect.
    sub.subscribe(realtimeChannel(this.cfg.queuePrefix)).then(
      () => { this.subscribedOnce = true; },
      (e: Error) => this.log.error(`subscribe failed: ${e.message}`),
    );
  }

  /** 'ok' when connected and subscribed, otherwise 'degraded' (the API itself keeps serving). */
  state(): 'ok' | 'degraded' {
    return this.sub?.status === 'ready' && this.subscribedOnce ? 'ok' : 'degraded';
  }

  private deliver(raw: string) {
    const m = decodeBusMessage(raw);
    if (!m) return void this.log.warn('dropped malformed realtime bus message');
    try {
      // every instance gets the bus message: deliver to its own sockets only, or the Redis adapter would multiply it by N
      this.realtime.emitToOrgLocal(m.organizationId, m.event, m.payload);
    } catch (e) {
      this.log.warn(`dropped realtime message ${m.event}: ${(e as Error).message}`);
    }
  }

  async onModuleDestroy() {
    this.sub?.disconnect();
  }
}
