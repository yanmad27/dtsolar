import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import Redis from 'ioredis';
import { redisOptions } from '../config/redis';
import { AppConfig } from '../config/config.module';
import { encodeBusMessage, isValidEventName, realtimeChannel, RealtimeEmitter, type RealtimeEventMap, type RealtimeEventName } from '../core/realtime';
import { isDecimalId } from '../core/validators';

/** Worker-process emitter: publishes to Redis; the API's RealtimeRelay delivers into the org room. */
@Injectable()
export class RedisRealtimePublisher extends RealtimeEmitter implements OnModuleDestroy {
  private readonly log = new Logger('RealtimePublisher');
  private readonly pub: Redis;
  private readonly prefix: string;
  constructor(cfg: AppConfig) {
    super();
    this.prefix = cfg.queuePrefix;
    this.pub = new Redis({ ...redisOptions(cfg.redis), maxRetriesPerRequest: 2 });
    this.pub.on('error', (e) => this.log.warn(`redis publisher: ${e.message}`));
  }
  async emitToOrg<K extends RealtimeEventName>(organizationId: string, event: K, payload: RealtimeEventMap[K]): Promise<void> {
    if (!isDecimalId(organizationId)) throw new Error('emitToOrg: organizationId must be a decimal id');
    if (!isValidEventName(event)) throw new Error('emitToOrg: invalid or reserved event name');
    await this.pub.publish(realtimeChannel(this.prefix), encodeBusMessage({ organizationId, event, payload }));
  }
  async onModuleDestroy() {
    this.pub.disconnect();
  }
}
