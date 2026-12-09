import { Inject, Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { AppConfig } from '../../config/config.module';
import { QueueProcessor, type JobHandler, type JobSchedule } from '../../core/queue';
import { JOB_PURGE_REFRESH_TOKENS, MAINTENANCE_QUEUE, type PurgeRefreshTokensData, type PurgeRefreshTokensResult } from '../../queue/queue.constants';
import { purgeRefreshTokens } from './purge-refresh-tokens';

/** Consumer side: runs only in the worker process (src/worker.ts). Example of the core QueueProcessor. */
@Injectable()
export class MaintenanceProcessor extends QueueProcessor {
  protected readonly queueName = MAINTENANCE_QUEUE;
  /** Idempotent: deleting already-purged families is a no-op, so retries/duplicates are harmless. */
  protected readonly handlers: Record<string, JobHandler<PurgeRefreshTokensData, PurgeRefreshTokensResult>> = {
    [JOB_PURGE_REFRESH_TOKENS]: ({ data }) => purgeRefreshTokens(this.ds, data.retentionDays ?? this.cfg.purgeRetentionDays),
  };
  protected override readonly schedules: JobSchedule[] = [
    { id: 'purge-refresh-tokens-daily', pattern: '0 3 * * *', jobName: JOB_PURGE_REFRESH_TOKENS },
  ];
  constructor(@Inject(AppConfig) private readonly cfg: AppConfig, private readonly ds: DataSource) {
    super(cfg);
  }
}
