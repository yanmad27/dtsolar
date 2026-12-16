import { Inject, Injectable } from '@nestjs/common';
import { UnrecoverableError } from 'bullmq';
import { DataSource } from 'typeorm';
import { AppConfig } from '../../config/config.module';
import { QueueProcessor, type JobHandler, type JobSchedule } from '../../core/queue';
import { isDecimalId } from '../../core/validators';
import { Site } from '../../database/entities/site.entity';
import { Clock, orgClock, type OrgClock } from '../../core/clock';
import { generateSite } from './telemetry.generator';
import { JOB_GENERATE_SITE, JOB_PURGE_RAW, JOB_REFRESH_ALL, TELEMETRY_QUEUE, type GenerateSiteData } from './telemetry.constants';
import { purgeRawTelemetry } from './telemetry-retention';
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
      const res = await generateSite(this.ds, org, data.siteId, { clock: orgClock(this.clock, org), fromDate }); // takes the site lock per chunk
      return res ?? { skipped: 'site not found for this organization' }; // deleted/foreign site: nothing to do, no retry
    }) as JobHandler<GenerateSiteData>,
    [JOB_REFRESH_ALL]: async () => this.refreshAll(),
    [JOB_PURGE_RAW]: async () => {
      const r = await purgeRawTelemetry(this.ds, this.clock, this.cfg);
      this.log.log(`telemetry.purge-raw ${r.mode === 'delete' ? 'DELETE' : r.mode === 'dry-run' ? 'DRY-RUN (would delete, nothing deleted)' : 'OFF'}: ${JSON.stringify(r)}`); // counts and org ids only
      return r;
    },
  } as Record<string, JobHandler<never, unknown>>;
  protected override readonly schedules: JobSchedule[] = [{ id: 'telemetry-refresh-15min', pattern: '*/15 * * * *', jobName: JOB_REFRESH_ALL },
    { id: 'telemetry-purge-raw-daily', pattern: '30 3 * * *', jobName: JOB_PURGE_RAW },
  ];

  constructor(@Inject(AppConfig) private readonly cfg: AppConfig, private readonly ds: DataSource, private readonly clock: Clock) { super(cfg); }

  /**
   * System job: each site is processed under ITS OWN organization id read from the database row. A site without
   * history (failed enqueue at creation), with a sample-producing device that never got samples (device added later) or
   * without weather gets a FULL generation; the others only a top-up of the last 2 local days. One failing site never
   * stops the others: it is logged (site id + message only) and the job fails at the end.
   * `onlyOrgs` restricts the run (tests); production passes nothing.
   */
  async refreshAll(nowOverride?: Date, onlyOrgs?: string[]): Promise<{ sites: number; samples: number; full: number }> {
    let sites = 0; let samples = 0; let full = 0;
    const failed: string[] = [];
    const clocks = new Map<string, OrgClock>(); // demo_now read once per org for the whole run
    let lastId = '0';
    for (;;) {
      const qb = this.ds.getRepository(Site).createQueryBuilder('s').select(['s.id', 's.organizationId']).where('s.id > :lastId', { lastId }).andWhere("s.status <> 'ban_nhap' AND s.telemetry_source = 'simulated'"); // drafts never get telemetry
      if (onlyOrgs) qb.andWhere('s.organization_id IN (:...orgs)', { orgs: onlyOrgs.length ? onlyOrgs : ['0'] });
      const batch = await qb.orderBy('s.id', 'ASC').limit(50).getMany();
      if (!batch.length) break;
      for (const s of batch) {
        try {
          let oc = clocks.get(s.organizationId);
          if (!oc) { oc = orgClock(this.clock, s.organizationId); clocks.set(s.organizationId, oc); }
          const now = nowOverride ?? (await oc()); // per org: demo_now when set, else fresh real time
          const yesterday = addDays(localDateOf(now), -1);
          const needsFull = await this.needsFullHistory(s.organizationId, s.id);
          const pendingFrom = needsFull ? null : await this.pendingFrom(s.id, yesterday); // interrupted/failed re-arm: resume from the earliest pending date
          const r = await generateSite(this.ds, s.organizationId, s.id, { now, fromDate: needsFull ? undefined : (pendingFrom ?? yesterday) });
          if (r) { sites++; samples += r.samples; if (needsFull) full++; }
        } catch (e) {
          failed.push(s.id);
          this.log.error(`refresh-all: site ${s.id} failed: ${(e as Error).message}`);
        }
      }
      lastId = batch[batch.length - 1].id;
    }
    if (failed.length) throw new Error(`telemetry.refresh-all: ${failed.length} site(s) failed (${failed.slice(0, 20).join(',')})`);
    return { sites, samples, full };
  }

  private async pendingFrom(siteId: string, fallback: string): Promise<string | null> {
    const r = (await this.ds.query("SELECT to_char(pending_from, 'YYYY-MM-DD') AS f FROM site_simulations WHERE site_id = $1 AND generation_status = 'pending'", [siteId]))[0];
    return r ? (r.f ?? fallback) : null;
  }

  private async needsFullHistory(org: string, siteId: string): Promise<boolean> {
    const r = (await this.ds.query(
      `SELECT
         (SELECT COUNT(*) FROM telemetry_daily WHERE site_id = $1) AS daily,
         (SELECT COUNT(*) FROM site_weather_samples WHERE site_id = $1) AS wx,
         (SELECT COUNT(*) FROM devices WHERE organization_id = $2 AND site_id = $1 AND deleted_at IS NULL AND type = 'inverter') AS inv,
         (SELECT COUNT(*) FROM devices d WHERE d.organization_id = $2 AND d.site_id = $1 AND d.deleted_at IS NULL AND d.type IN ('inverter', 'meter')
            AND NOT EXISTS (SELECT 1 FROM telemetry_samples t WHERE t.device_id = d.id)) AS missing`,
      [siteId, org],
    ))[0];
    return Number(r.wx) === 0 || (Number(r.inv) > 0 && Number(r.daily) === 0) || Number(r.missing) > 0;
  }
}
