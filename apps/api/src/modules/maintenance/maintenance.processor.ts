import { Inject, Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { Job, Queue, Worker } from 'bullmq';
import { DataSource } from 'typeorm';
import { APP_ENV } from '../../config/config.module';
import type { AppEnv } from '../../config/env';
import {
  JOB_PURGE_REFRESH_TOKENS, MAINTENANCE_QUEUE, type PurgeRefreshTokensData, type PurgeRefreshTokensResult,
} from '../../queue/queue.constants';
import { purgeRefreshTokens } from './purge-refresh-tokens';

/** Consumer side: runs only in the worker process (src/worker.ts). */
@Injectable()
export class MaintenanceProcessor implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger('Worker');
  private worker?: Worker;
  private scheduler?: Queue;
  constructor(@Inject(APP_ENV) private readonly env: AppEnv, private readonly ds: DataSource) {}

  async onModuleInit() {
    const connection = { host: this.env.redis.host, port: this.env.redis.port };
    this.worker = new Worker(MAINTENANCE_QUEUE, (job) => this.handle(job), { connection, concurrency: 2 });
    this.worker.on('completed', (j) => this.log.log(`job ${j.name}#${j.id} completed ${JSON.stringify(j.returnvalue)}`));
    this.worker.on('failed', (j, e) => this.log.error(`job ${j?.name}#${j?.id} failed: ${e.message}`));
    this.worker.on('error', (e) => this.log.error(e.message));
    // Daily repeatable job; upsert keeps a single schedule across restarts.
    this.scheduler = new Queue(MAINTENANCE_QUEUE, { connection });
    this.scheduler.on('error', () => undefined);
    await this.scheduler.upsertJobScheduler('purge-refresh-tokens-daily', { pattern: '0 3 * * *' }, { name: JOB_PURGE_REFRESH_TOKENS, data: {} });
    this.log.log(`worker listening on queue "${MAINTENANCE_QUEUE}"`);
  }

  async handle(job: Job): Promise<PurgeRefreshTokensResult> {
    if (job.name !== JOB_PURGE_REFRESH_TOKENS) throw new Error(`Unknown job ${job.name}`);
    const data = job.data as PurgeRefreshTokensData;
    return purgeRefreshTokens(this.ds, data.retentionDays ?? this.env.purgeRetentionDays);
  }

  async onModuleDestroy() {
    await this.worker?.close();
    await this.scheduler?.close();
  }
}
