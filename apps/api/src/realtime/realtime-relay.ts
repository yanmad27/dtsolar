import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import Redis from 'ioredis';
import { AppConfig } from '../config/config.module';
import { decodeBusMessage, REALTIME_CHANNEL } from '../core/realtime';
import { RealtimeService } from './realtime.service';

/** API process: relays worker-published events (Redis pub/sub) into the `org:<id>` room. */
@Injectable()
export class RealtimeRelay implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger('RealtimeRelay');
  private sub?: Redis;
  constructor(private readonly cfg: AppConfig, private readonly realtime: RealtimeService) {}

  async onModuleInit() {
    this.sub = new Redis({ host: this.cfg.redis.host, port: this.cfg.redis.port, maxRetriesPerRequest: null });
    this.sub.on('error', (e) => this.log.warn(`redis subscriber: ${e.message}`));
    this.sub.on('message', (_channel, raw) => {
      const m = decodeBusMessage(raw);
      if (!m) return void this.log.warn('dropped malformed realtime bus message');
      this.realtime.emitToOrg(m.organizationId, m.event, m.payload);
    });
    await this.sub.subscribe(REALTIME_CHANNEL).catch((e: Error) => this.log.warn(`subscribe failed: ${e.message}`));
  }

  async onModuleDestroy() {
    this.sub?.disconnect();
  }
}
