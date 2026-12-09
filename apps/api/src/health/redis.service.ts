import { Inject, Injectable, OnModuleDestroy } from '@nestjs/common';
import Redis from 'ioredis';
import { APP_ENV } from '../config/config.module';
import type { AppEnv } from '../config/env';
import { redisOptions } from '../config/redis';

@Injectable()
export class RedisService implements OnModuleDestroy {
  private readonly client: Redis;
  constructor(@Inject(APP_ENV) env: AppEnv) {
    this.client = new Redis({
      ...redisOptions(env.redis), lazyConnect: true, maxRetriesPerRequest: 1,
      connectTimeout: 1500, retryStrategy: () => null, enableOfflineQueue: false,
    });
    this.client.on('error', () => undefined);
  }
  async ping(): Promise<boolean> {
    try {
      if (this.client.status === 'wait' || this.client.status === 'end') await this.client.connect();
      return (await this.client.ping()) === 'PONG';
    } catch {
      return false;
    }
  }
  async onModuleDestroy() {
    this.client.disconnect();
  }
}
