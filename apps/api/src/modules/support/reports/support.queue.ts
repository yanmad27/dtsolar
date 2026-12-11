import { Inject, Injectable } from '@nestjs/common';
import { APP_ENV } from '../../../config/config.module';
import type { AppEnv } from '../../../config/env';
import { QueueProducer } from '../../../core/queue';

export const SUPPORT_QUEUE = 'support';
export const JOB_CREATE_ISSUE = 'support.create-issue';
export const JOB_SWEEP_PENDING = 'support.sweep-pending';
export const CREATE_ISSUE_ATTEMPTS = 5;
export const CREATE_ISSUE_BACKOFF_MS = 30_000;

export interface CreateIssuePayload { reportId: string }

/** BullMQ rejects ':' in custom ids. One id per (report, epoch): a kept failed job of an older epoch never blocks a new one. */
export const createIssueJobId = (reportId: string, epoch: number): string => `support-report-${reportId}-${epoch}`;

/** Producer used by the API (on create) and by the worker's sweeper. The caller's org is passed explicitly from the DB row or the JWT. */
@Injectable()
export class SupportQueue extends QueueProducer {
  constructor(@Inject(APP_ENV) env: AppEnv) { super(SUPPORT_QUEUE, env); }

  enqueueCreateIssue(organizationId: string, reportId: string, epoch: number): Promise<string> {
    return this.enqueue<CreateIssuePayload>(JOB_CREATE_ISSUE, { reportId }, {
      user: { organizationId }, jobId: createIssueJobId(reportId, epoch),
      attempts: CREATE_ISSUE_ATTEMPTS, backoff: { type: 'exponential', delay: CREATE_ISSUE_BACKOFF_MS },
    });
  }
}
