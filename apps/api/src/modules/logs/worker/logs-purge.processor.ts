import { Inject, Injectable, Logger } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { AppConfig } from '../../../config/config.module';
import { QueueProcessor, type JobHandler, type JobSchedule } from '../../../core/queue';
import { JOB_LOGS_PURGE, LOGS_QUEUE, purgeAppLogs, purgeSupportReports } from './logs-purge';

/** Daily retention purge of `app_logs` (LOG_RETENTION_DAYS) and of old support-report data (SUPPORT_REPORT_RETENTION_DAYS). */
@Injectable()
export class LogsPurgeProcessor extends QueueProcessor {
  private readonly purgeLog = new Logger(LogsPurgeProcessor.name);
  protected readonly queueName = LOGS_QUEUE;
  protected readonly handlers: Record<string, JobHandler<object, unknown>> = {
    [JOB_LOGS_PURGE]: async () => {
      const cutoff = new Date(Date.now() - this.cfg.logRetentionDays * 86_400_000);
      const logs = await purgeAppLogs(this.ds, cutoff);
      const reportCutoff = new Date(Date.now() - this.cfg.support.reportRetentionDays * 86_400_000);
      const reports = await purgeSupportReports(this.ds, reportCutoff);
      this.purgeLog.log(`logs.purge: deleted ${logs.deleted} app_logs, cleared ${reports.cleared} support reports (cutoff ${reportCutoff.toISOString()})`);
      return { ...logs, cutoff: cutoff.toISOString(), reportsCleared: reports.cleared, reportCutoff: reportCutoff.toISOString() };
    },
  };
  protected override readonly schedules: JobSchedule[] = [{ id: 'logs-purge-daily', pattern: '30 3 * * *', jobName: JOB_LOGS_PURGE }];
  constructor(@Inject(AppConfig) private readonly cfg: AppConfig, private readonly ds: DataSource) { super(cfg); }
}
