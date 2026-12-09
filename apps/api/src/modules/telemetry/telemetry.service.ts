import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import type { SimulateTelemetryResult, SimulationProfile } from '@dt/shared';
import type { AuthUser } from '../../common/decorators';
import { appError } from '../../core/errors';
import { TenantCrudService } from '../../core/tenant-crud.service';
import { Device } from '../../database/entities/device.entity';
import { Site } from '../../database/entities/site.entity';
import { lockOwned } from '../../database/lock-owned';
import { SiteSimulation } from '../../database/entities/site-simulation.entity';
import { DEFAULT_DROP_PERCENT } from './sim-model';
import { ensureSimulation, estimateSampleRows, generateSite, SAMPLE_DAYS } from './telemetry.generator';
import { TelemetryQueue } from './telemetry.queue';
import { addDays, isValidDate, localDateOf } from './time';

/** Largest regeneration done inside the HTTP request (~1-2 s of upserts); bigger ones go to the worker (202). */
export const MAX_SYNC_ROWS = 30_000;

@Injectable()
export class TelemetryService extends TenantCrudService<Site> {
  protected readonly notFoundMessage = 'Không tìm thấy công trình';
  protected readonly alias = 's';

  constructor(@InjectRepository(Site) repo: Repository<Site>, private readonly ds: DataSource, private readonly queue: TelemetryQueue) { super(repo); }

  /**
   * Re-arms/changes the scenario of one site and regenerates what changed: from the day before the OLD or NEW anchor
   * (whichever is earlier) to today. Synchronous when it is at most MAX_SYNC_ROWS rows, otherwise a worker job (202).
   */
  async simulate(u: AuthUser, siteId: string, body: { profile?: SimulationProfile; anchorDate?: string }, now = new Date()): Promise<SimulateTelemetryResult> {
    await this.findOwned(u, siteId); // 404 for missing / other tenant / malformed id
    const today = localDateOf(now);
    if (body.anchorDate !== undefined && (!isValidDate(body.anchorDate) || body.anchorDate > today || body.anchorDate < addDays(today, -(SAMPLE_DAYS - 1)))) {
      throw appError('VALIDATION', `Ngày mốc phải nằm trong ${SAMPLE_DAYS} ngày gần nhất (đến hôm nay)`);
    }
    const devices = await this.ds.getRepository(Device).count({ where: { siteId, organizationId: u.organizationId } });
    const prepared = await this.ds.transaction(async (m) => {
      await lockOwned(m, Site, siteId, u.organizationId, this.notFoundMessage); // serialize with site delete/update
      const old = await ensureSimulation(m, u.organizationId, siteId, now); // missing row (site older than D4a): default output_drop
      const profile = body.profile ?? old.profile;
      const anchorDate = profile === 'normal' ? null : (body.anchorDate ?? today);
      const dropPercent = Number(old.dropPercent) || DEFAULT_DROP_PERCENT;
      const oldDay = old.profile === 'normal' || !old.anchorDate ? null : addDays(old.anchorDate, -1);
      const newDay = anchorDate ? addDays(anchorDate, -1) : null;
      const floor = addDays(today, -(SAMPLE_DAYS - 1));
      const earliest = [oldDay, newDay, addDays(today, -1)].filter((d): d is string => !!d).sort()[0];
      const fromDate = earliest < floor ? floor : earliest;
      await m.update(SiteSimulation, { id: old.id }, { profile, anchorDate, updatedBy: u.userId });
      const sync = estimateSampleRows(devices, fromDate, now) <= MAX_SYNC_ROWS;
      const res = sync ? await generateSite(m, u.organizationId, siteId, { now, fromDate }) : null;
      return { profile, anchorDate, dropPercent, fromDate, sync, res };
    });
    const base = { siteId, profile: prepared.profile, anchorDate: prepared.anchorDate, dropPercent: prepared.dropPercent, from: prepared.fromDate, to: today, simulated: true as const };
    if (prepared.sync && prepared.res) return { ...base, status: 'completed', samples: prepared.res.samples };
    await this.queue.enqueueRegenerate(u, siteId, prepared.fromDate);
    return { ...base, status: 'queued', samples: 0 };
  }
}
