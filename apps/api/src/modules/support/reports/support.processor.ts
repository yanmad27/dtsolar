import { Inject, Injectable } from '@nestjs/common';
import { AppConfig } from '../../../config/config.module';
import { QueueProcessor, type JobHandler, type JobSchedule } from '../../../core/queue';
import { SupportIssueService } from './support-issue.service';
import { JOB_CREATE_ISSUE, JOB_SWEEP_PENDING, SUPPORT_QUEUE, type CreateIssuePayload } from './support.queue';

/** The `support` queue consumer. Concurrency 1: GitHub writes are serialised (secondary rate limits). */
@Injectable()
export class SupportProcessor extends QueueProcessor {
  protected readonly queueName = SUPPORT_QUEUE;
  protected override readonly concurrency = 1;
  protected readonly handlers: Record<string, JobHandler<never, unknown>> = {
    [JOB_CREATE_ISSUE]: (async ({ job, data }) => {
      const reportId = typeof data.reportId === 'string' && /^[1-9]\d{0,19}$/.test(data.reportId) ? data.reportId : undefined;
      if (!reportId) return 'bad-payload';
      return this.issues.process(reportId, data.organizationId, {
        jobId: String(job.id), jobName: job.name, attemptsMade: job.attemptsMade, maxAttempts: job.opts.attempts ?? 1,
      });
    }) as JobHandler<CreateIssuePayload, unknown> as JobHandler<never, unknown>,
    [JOB_SWEEP_PENDING]: () => this.issues.sweep(),
  };
  protected override readonly schedules: JobSchedule[] = [{ id: 'support-sweep-pending', pattern: '*/5 * * * *', jobName: JOB_SWEEP_PENDING }];
  constructor(@Inject(AppConfig) cfg: AppConfig, private readonly issues: SupportIssueService) { super(cfg); }
}
