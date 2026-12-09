import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import Redis from 'ioredis';
import { AppConfig } from '../config/config.module';
import { encodeBusMessage, REALTIME_CHANNEL, RealtimeEmitter, type RealtimeEventMap, type RealtimeEventName } from '../core/realtime';
import { isDecimalId } from '../core/validators';

/** Worker-process emitter: publishes to Redis; the API's RealtimeRelay delivers into the org room. */
@Injectable()
export class RedisRealtimePublisher extends RealtimeEmitter implements OnModuleDestroy {
  private readonly log = new Logger('RealtimePublisher');
  private readonly pub: Redis;
  constructor(cfg: AppConfig) {
    super();
    this.pub = new Redis({ host: cfg.redis.host, port: cfg.redis.port, maxRetriesPerRequest: 2 });
    this.pub.on('error', (e) => this.log.warn(`redis publisher: ${e.message}`));
  }
  async emitToOrg<K extends RealtimeEventName>(organizationId: string, event: K, payload: RealtimeEventMap[K]): Promise<void> {
    if (!isDecimalId(organizationId)) throw new Error('emitToOrg: organizationId must be a decimal id');
    await this.pub.publish(REALTIME_CHANNEL, encodeBusMessage({ organizationId, event, payload }));
  }
  async onModuleDestroy() {
    this.pub.disconnect();
  }
}
