import { Inject, Injectable, OnModuleDestroy } from '@nestjs/common';
import { Queue } from 'bullmq';
import { APP_ENV } from '../../config/config.module';
import type { AppEnv } from '../../config/env';
import { JOB_PURGE_REFRESH_TOKENS, MAINTENANCE_QUEUE, type PurgeRefreshTokensData } from '../../queue/queue.constants';

/** Producer side (API process). The worker process consumes. */
@Injectable()
export class MaintenanceQueueService implements OnModuleDestroy {
  private readonly queue: Queue;
  constructor(@Inject(APP_ENV) env: AppEnv) {
    this.queue = new Queue(MAINTENANCE_QUEUE, { connection: { host: env.redis.host, port: env.redis.port } });
    this.queue.on('error', () => undefined);
  }
  async enqueuePurgeRefreshTokens(data: PurgeRefreshTokensData = {}): Promise<string> {
    const job = await this.queue.add(JOB_PURGE_REFRESH_TOKENS, data, { removeOnComplete: 100, removeOnFail: 100 });
    return String(job.id);
  }
  async onModuleDestroy() {
    await this.queue.close();
  }
}
