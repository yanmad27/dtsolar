import { HttpException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import type { SimulateTelemetryResult, SimulationProfile } from '@dt/shared';
import type { AuthUser } from '../../common/decorators';
import { appError } from '../../core/errors';

const DRAFT_MSG = 'Công trình đang là bản nháp, chưa thể mô phỏng dữ liệu';
import { TenantCrudService } from '../../core/tenant-crud.service';
import { Device } from '../../database/entities/device.entity';
import { SiteSimulation } from '../../database/entities/site-simulation.entity';
import { Site } from '../../database/entities/site.entity';
import { lockOwned } from '../../database/lock-owned';
import { DEFAULT_DROP_PERCENT } from './sim-model';
import { Clock, orgClock } from '../../core/clock';
import { ensureSimulation, estimateSampleRows, generateSite, historyFloor, SAMPLE_DAYS } from './telemetry.generator';
import { TelemetryQueue } from './telemetry.queue';
import { addDays, isValidDate, localDateOf } from './time';

/** Largest regeneration done inside the HTTP request (~1-2 s of upserts); bigger ones go to the worker (202). */
export const MAX_SYNC_ROWS = 30_000;
/** Minimum real time between two accepted simulate requests of the SAME site (429 inside the window). */
export const SIMULATE_COOLDOWN_MS = 30_000;

@Injectable()
export class TelemetryService extends TenantCrudService<Site> {
  protected readonly notFoundMessage = 'Không tìm thấy công trình';
  protected readonly alias = 's';

  constructor(@InjectRepository(Site) repo: Repository<Site>, private readonly ds: DataSource, private readonly queue: TelemetryQueue, private readonly clock: Clock) { super(repo); }

  /**
   * Re-arms/changes the scenario of one site and regenerates what changed: from the day before the OLD or NEW anchor
   * (whichever is earlier, even when it is older than 30 days, so counters and daily values stay coherent) to today.
   * Everything runs under the site row lock (see generateSite). Synchronous up to MAX_SYNC_ROWS rows, otherwise a
   * worker job (202). Per-site cooldown (429) bounds abuse; queued jobs use a deterministic id so duplicates coalesce.
   */
  async simulate(u: AuthUser, siteId: string, body: { profile?: SimulationProfile; anchorDate?: string }): Promise<SimulateTelemetryResult> {
    const owned = await this.findOwned(u, siteId); // 404 for missing / other tenant / malformed id
    if (owned.telemetrySource === 'vendor') throw appError('CONFLICT', 'Công trình dùng dữ liệu thật, không thể tạo dữ liệu mô phỏng');
    if (owned.status === 'ban_nhap') throw appError('CONFLICT', DRAFT_MSG);
    const orgNow = orgClock(this.clock, u.organizationId); // demo_now looked up once for this request
    const now = await orgNow();
    const today = localDateOf(now);
    if (body.anchorDate !== undefined && (!isValidDate(body.anchorDate) || body.anchorDate > today || body.anchorDate < addDays(today, -(SAMPLE_DAYS - 1)))) {
      throw appError('VALIDATION', `Ngày mốc phải nằm trong ${SAMPLE_DAYS} ngày gần nhất (đến hôm nay)`);
    }
    const prepared = await this.ds.transaction(async (m) => {
      const locked = await lockOwned(m, Site, siteId, u.organizationId, this.notFoundMessage); // serialize with generation, site update/delete
      if (locked.telemetrySource === 'vendor') throw appError('CONFLICT', 'Công trình dùng dữ liệu thật, không thể tạo dữ liệu mô phỏng');
      if (locked.status === 'ban_nhap') throw appError('CONFLICT', DRAFT_MSG);
      const old = await ensureSimulation(m, u.organizationId, siteId, now); // missing row (site older than D4a): default output_drop
      const wall = new Date(); // cooldown uses real time, not the business clock
      if (old.lastSimulateAt && wall.getTime() - new Date(old.lastSimulateAt).getTime() < SIMULATE_COOLDOWN_MS) {
        throw new HttpException('Công trình vừa được mô phỏng lại, vui lòng thử lại sau vài giây', 429);
      }
      const profile = body.profile ?? old.profile;
      const anchorDate = profile === 'normal' ? null : (body.anchorDate ?? today);
      const dropPercent = Number(old.dropPercent) || DEFAULT_DROP_PERCENT;
      const oldDay = old.profile === 'normal' || !old.anchorDate ? null : addDays(old.anchorDate, -1);
      const newDay = anchorDate ? addDays(anchorDate, -1) : null;
      const floor = historyFloor(today);
      const earliest = [oldDay, newDay, addDays(today, -1)].filter((d): d is string => !!d).sort()[0];
      const fromDate = earliest < floor ? floor : earliest;
      const pendingFrom = old.generationStatus === 'pending' && old.pendingFrom && String(old.pendingFrom).slice(0, 10) < fromDate ? String(old.pendingFrom).slice(0, 10) : fromDate;
      // pending + pending_from commit in the SAME transaction as the scenario change; only the last chunk of a covering run clears it
      await m.update(SiteSimulation, { id: old.id }, { profile, anchorDate, updatedBy: u.userId, lastSimulateAt: wall, generationStatus: 'pending', pendingFrom, revision: old.revision + 1 });
      const devices = await m.getRepository(Device).count({ where: { siteId, organizationId: u.organizationId } });
      return { profile, anchorDate, dropPercent, fromDate, sync: estimateSampleRows(devices, fromDate, now) <= MAX_SYNC_ROWS };
    });
    const base = { siteId, profile: prepared.profile, anchorDate: prepared.anchorDate, dropPercent: prepared.dropPercent, from: prepared.fromDate, to: today, simulated: true as const };
    if (prepared.sync) {
      const res = await generateSite(this.ds, u.organizationId, siteId, { clock: orgNow, fromDate: prepared.fromDate });
      if (!res) throw appError('NOT_FOUND', this.notFoundMessage); // deleted between the update and the generation
      return { ...base, status: 'completed', samples: res.samples };
    }
    await this.queue.enqueueRegenerate(u, siteId, prepared.fromDate, `${prepared.profile}-${prepared.anchorDate ?? 'none'}-${Math.floor(Date.now() / SIMULATE_COOLDOWN_MS)}`);
    return { ...base, status: 'queued', samples: 0 };
  }
}
