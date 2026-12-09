import { Inject, Injectable } from '@nestjs/common';
import { UnrecoverableError } from 'bullmq';
import { DataSource } from 'typeorm';
import { AppConfig } from '../../config/config.module';
import { QueueProcessor, type JobHandler, type JobSchedule } from '../../core/queue';
import { isDecimalId } from '../../core/validators';
import { Site } from '../../database/entities/site.entity';
import { generateSite } from './telemetry.generator';
import { JOB_GENERATE_SITE, JOB_REFRESH_ALL, TELEMETRY_QUEUE, type GenerateSiteData } from './telemetry.constants';
import { addDays, isValidDate, localDateOf } from './time';

/** Consumer (worker process). Both jobs are idempotent upserts, so retries and duplicates are harmless. */
@Injectable()
export class TelemetryProcessor extends QueueProcessor {
  protected readonly queueName = TELEMETRY_QUEUE;
  protected readonly handlers: Record<string, JobHandler<never, unknown>> = {
    [JOB_GENERATE_SITE]: (async ({ data, requireOrganizationId }) => {
      const org = requireOrganizationId(); // from the enqueuing verified user / seed context, never from client data
      if (!isDecimalId(data.siteId)) throw new UnrecoverableError('telemetry.generate-site: invalid siteId');
      const fromDate = data.fromDate && isValidDate(data.fromDate) ? data.fromDate : undefined;
      const res = await this.ds.transaction((m) => generateSite(m, org, data.siteId, { fromDate }));
      return res ?? { skipped: 'site not found for this organization' }; // deleted/foreign site: nothing to do, no retry
    }) as JobHandler<GenerateSiteData>,
    [JOB_REFRESH_ALL]: async () => this.refreshAll(),
  } as Record<string, JobHandler<never, unknown>>;
  protected override readonly schedules: JobSchedule[] = [{ id: 'telemetry-refresh-15min', pattern: '*/15 * * * *', jobName: JOB_REFRESH_ALL }];

  constructor(@Inject(AppConfig) cfg: AppConfig, private readonly ds: DataSource) { super(cfg); }

  /** System job: each site is processed under ITS OWN organization id read from the database row. */
  async refreshAll(now = new Date()): Promise<{ sites: number; samples: number }> {
    const fromDate = addDays(localDateOf(now), -1);
    let sites = 0;
    let samples = 0;
    let lastId = '0';
    for (;;) {
      const batch = await this.ds.getRepository(Site).createQueryBuilder('s').select(['s.id', 's.organizationId']).where('s.id > :lastId', { lastId }).orderBy('s.id', 'ASC').limit(50).getMany();
      if (!batch.length) break;
      for (const s of batch) {
        const r = await this.ds.transaction((m) => generateSite(m, s.organizationId, s.id, { now, fromDate }));
        if (r) { sites++; samples += r.samples; }
      }
      lastId = batch[batch.length - 1].id;
    }
    return { sites, samples };
  }
}
