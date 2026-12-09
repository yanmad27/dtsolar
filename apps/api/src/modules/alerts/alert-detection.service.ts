import { Injectable } from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';
import { severityForDrop, type AlertDto, type DetectResult, type DetectSkip } from '@dt/shared';
import { AppConfig } from '../../config/config.module';
import { assertOwned } from '../../core/tenant-crud.service';
import { Alert } from '../../database/entities/alert.entity';
import { Device } from '../../database/entities/device.entity';
import { Site } from '../../database/entities/site.entity';
import { lockOwned } from '../../database/lock-owned';
import { Clock } from '../telemetry/telemetry.clock';
import { addDays, localDateOf } from '../telemetry/time';
import { inverterTrailingComparison, type TrailingComparison } from '../telemetry/trailing-comparison';
import { dayEnd, deviceCodeOf, round, toAlertDto } from './alert-mapper';

export interface DetectActor { organizationId: string; userId: string | null }
export interface GenerationState { ready: boolean; revision: number }

const ALERT_TYPE = 'output_drop' as const;

interface Candidate { device: Device; date: string; end: Date; cmp: TrailingComparison; dropPct: number }

/**
 * Output-drop detection (docs/api-contract.md "Alerts & analysis"). Per inverter of the site it compares local day D =
 * today (and, unless today already breached, D-1) with the trailing 7-day mean of the same slots via
 * `inverterTrailingComparison`. `unavailable` (incl. `regenerating`) never alerts. The site's generation state + revision is read
 * BEFORE and AFTER the comparisons and a result is accepted only when both reads are `ready` with the same revision (a
 * regeneration finishing mid-read can leave mixed history marked ok). Bounded: <= 2 comparisons per inverter, synchronous.
 */
@Injectable()
export class AlertDetectionService {
  constructor(private readonly ds: DataSource, private readonly clock: Clock, private readonly cfg: AppConfig) {}

  async detectSite(actor: DetectActor, siteId: string): Promise<DetectResult> {
    const org = actor.organizationId;
    await assertOwned(this.ds.manager, Site, siteId, org, 'Không tìm thấy công trình');
    const threshold = this.cfg.alertDropThresholdPercent;
    const now = this.clock.now();
    const today = localDateOf(now);
    const yesterday = addDays(today, -1);
    const devices = await this.ds.getRepository(Device).find({ where: { organizationId: org, siteId, type: 'inverter' }, order: { id: 'ASC' } });
    const skipped: DetectSkip[] = [];
    const candidates: Candidate[] = [];
    const skip = (d: Device, date: string, reason: DetectSkip['reason']) => skipped.push({ deviceId: d.id, deviceCode: deviceCodeOf(d.serial), date, reason });

    const before = await this.state(this.ds.manager, org, siteId);
    if (!before.ready) {
      for (const d of devices) skip(d, today, 'regenerating');
    } else {
      for (const d of devices) {
        for (const date of [today, yesterday]) {
          const end = date === today ? now : dayEnd(date);
          const cmp = await this.compare(org, d.id, date, end);
          if (cmp.status !== 'ok' || cmp.changePercent === null) { skip(d, date, cmp.reason ?? 'baseline_incomplete'); continue; }
          const dropPct = round(-cmp.changePercent, 2);
          if (dropPct < threshold) continue; // healthy window: keep looking at D-1
          candidates.push({ device: d, date, end, cmp, dropPct });
          break; // today's breach covers D-1 of the same inverter
        }
      }
      const after = await this.state(this.ds.manager, org, siteId);
      if (!after.ready || after.revision !== before.revision) {
        // A regeneration started/finished while comparing: nothing read in between can be trusted.
        candidates.length = 0;
        skipped.length = 0;
        for (const d of devices) skip(d, today, after.ready ? 'state_changed' : 'regenerating');
      }
    }

    const written = await this.ds.transaction((m) => this.persist(m, actor, siteId, candidates, threshold, now));
    const names = await this.siteName(org, siteId);
    const dto = (a: Alert): AlertDto => toAlertDto(a, { siteName: names.name, siteSlug: names.slug, deviceCode: deviceCodeOf(devices.find((d) => d.id === a.deviceId)?.serial ?? ''), latestAnalysisId: null, latestAnalysisVersion: null });
    return { siteId, evaluatedAt: now.toISOString(), thresholdPercent: threshold, created: written.created.map(dto), updated: written.updated.map(dto), unchanged: written.unchanged.map(dto), skipped, simulated: true };
  }

  /** Overridable seam: tests drive the before/after race through it. */
  protected compare(org: string, deviceId: string, date: string, end: Date): Promise<TrailingComparison> {
    return inverterTrailingComparison(this.ds.manager, org, deviceId, date, end);
  }

  /** Generation state of the site's simulation (no row = nothing was ever generated = `ready`, revision -1; the comparison is then unavailable). */
  async state(m: EntityManager, org: string, siteId: string): Promise<GenerationState> {
    const rows: { s: string; r: number }[] = await m.query('SELECT `generation_status` AS s, `revision` AS r FROM `site_simulations` WHERE `organization_id` = ? AND `site_id` = ? AND `deleted_at` IS NULL', [org, siteId]);
    return rows.length ? { ready: rows[0].s === 'ready', revision: Number(rows[0].r) } : { ready: true, revision: -1 };
  }

  private async siteName(org: string, siteId: string) {
    const s = await this.ds.getRepository(Site).findOne({ where: { id: siteId, organizationId: org }, select: { name: true, slug: true } });
    return { name: s?.name ?? null, slug: s?.slug ?? null };
  }

  private async persist(m: EntityManager, actor: DetectActor, siteId: string, cands: Candidate[], threshold: number, now: Date) {
    const out = { created: [] as Alert[], updated: [] as Alert[], unchanged: [] as Alert[] };
    if (!cands.length) return out;
    await lockOwned(m, Site, siteId, actor.organizationId, 'Không tìm thấy công trình'); // serialise concurrent detections of one site
    const repo = m.getRepository(Alert);
    for (const c of cands) {
      const key = { organizationId: actor.organizationId, siteId, deviceId: c.device.id, type: ALERT_TYPE, windowDate: c.date };
      const code = deviceCodeOf(c.device.serial);
      const values = {
        severity: severityForDrop(c.dropPct), windowEnd: c.end, thresholdPct: String(threshold), dropPct: c.dropPct.toFixed(2),
        baselineValue: round(c.cmp.trailingAvgKwh, 3).toFixed(3), currentValue: round(c.cmp.currentKwh, 3).toFixed(3), unit: 'kWh',
        expectedSlots: c.cmp.expectedSlots, currentSlots: c.cmp.currentSlots, baselineDays: c.cmp.baselineDays,
        title: 'Sản lượng giảm bất thường', description: `Sản lượng ${code} giảm bất thường (-${c.dropPct.toFixed(1).replace('.', ',')} %) so với mức trung bình 7 ngày.`,
      };
      const existing = await repo.findOne({ where: key, withDeleted: true });
      if (!existing) {
        out.created.push(await repo.save(repo.create({ ...key, ...values, status: 'mo', detectedAt: now, lastDetectedAt: now, fixtureKey: null, simulated: true, createdBy: actor.userId, updatedBy: actor.userId })));
        continue;
      }
      if (existing.deletedAt || existing.status !== 'mo') { out.unchanged.push(existing); continue; }
      const changed = existing.dropPct !== values.dropPct || existing.baselineValue !== values.baselineValue || existing.currentValue !== values.currentValue || existing.severity !== values.severity || existing.currentSlots !== values.currentSlots;
      await repo.update({ id: existing.id, organizationId: actor.organizationId }, changed ? { ...values, lastDetectedAt: now, updatedBy: actor.userId } : { lastDetectedAt: now });
      const fresh = await repo.findOneByOrFail({ id: existing.id, organizationId: actor.organizationId });
      (changed ? out.updated : out.unchanged).push(fresh);
    }
    return out;
  }
}
