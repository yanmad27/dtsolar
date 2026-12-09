import { Inject, Injectable } from '@nestjs/common';
import type { AuthUser } from '../../common/decorators';
import { AppConfig } from '../../config/config.module';
import { QueueProducer } from '../../core/queue';
import { JOB_GENERATE_SITE, TELEMETRY_QUEUE, type GenerateSiteData } from './telemetry.constants';

/** Producer (API process). The organization is copied from the verified user by the core queue base, never from input. */
@Injectable()
export class TelemetryQueue extends QueueProducer {
  constructor(@Inject(AppConfig) cfg: AppConfig) { super(TELEMETRY_QUEUE, cfg); }

  /** Site creation: one job per site (`jobId` dedupes a retried create while the job still exists). */
  enqueueGenerateSite(user: Pick<AuthUser, 'organizationId'>, siteId: string): Promise<string> {
    return this.enqueue<GenerateSiteData>(JOB_GENERATE_SITE, { siteId }, { user, jobId: `telemetry-generate-${siteId}` });
  }

  /** Simulate endpoint over the synchronous budget: regenerate from `fromDate` in the worker. */
  enqueueRegenerate(user: Pick<AuthUser, 'organizationId'>, siteId: string, fromDate: string, scenarioKey: string): Promise<string> {
    // deterministic id per (site, range, scenario, 30 s window): repeated requests coalesce into one job
    return this.enqueue<GenerateSiteData>(JOB_GENERATE_SITE, { siteId, fromDate }, { user, jobId: `telemetry-regen-${siteId}-${fromDate}-${scenarioKey}` });
  }
}
