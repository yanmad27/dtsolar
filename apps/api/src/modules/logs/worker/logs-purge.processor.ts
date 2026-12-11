import { Inject, Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { AppConfig } from '../../../config/config.module';
import { QueueProcessor, type JobHandler, type JobSchedule } from '../../../core/queue';
import { JOB_LOGS_PURGE, LOGS_QUEUE, purgeAppLogs } from './logs-purge';

/** Daily retention purge of `app_logs` (LOG_RETENTION_DAYS). */
@Injectable()
export class LogsPurgeProcessor extends QueueProcessor {
  protected readonly queueName = LOGS_QUEUE;
  protected readonly handlers: Record<string, JobHandler<object, unknown>> = {
    [JOB_LOGS_PURGE]: async () => {
      const cutoff = new Date(Date.now() - this.cfg.logRetentionDays * 86_400_000);
      return { ...(await purgeAppLogs(this.ds, cutoff)), cutoff: cutoff.toISOString() };
    },
  };
  protected override readonly schedules: JobSchedule[] = [{ id: 'logs-purge-daily', pattern: '30 3 * * *', jobName: JOB_LOGS_PURGE }];
  constructor(@Inject(AppConfig) private readonly cfg: AppConfig, private readonly ds: DataSource) { super(cfg); }
}
