import { Injectable } from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';
import type { DetectResult, DetectSkip, Severity } from '@dt/shared';
import { AppConfig } from '../../config/config.module';
import { appError } from '../../core/errors';
import { assertOwned } from '../../core/tenant-crud.service';
import { Alert } from '../../database/entities/alert.entity';
import { Device } from '../../database/entities/device.entity';
import { Site } from '../../database/entities/site.entity';
import { lockOwned } from '../../database/lock-owned';
import { Clock } from '../../core/clock';
import { addDays, localDateOf } from '../telemetry/time';
import { inverterTrailingComparison, type TrailingComparison } from '../telemetry/trailing-comparison';
import { hydrateAlerts } from './alert-hydrate';
import { classifyDrop, dayEnd, deviceCodeOf, round } from './alert-mapper';

export interface DetectActor { organizationId: string; userId: string | null }
export interface GenerationState { ready: boolean; revision: number }

const ALERT_TYPE = 'output_drop' as const;

interface Candidate { device: Device; date: string; end: Date; cmp: TrailingComparison; dropPct: number; severity: Severity }

/** A site evaluated less than this long ago (injected Clock) is not re-evaluated: the stored alerts are returned (no write). */
export const DETECT_COOLDOWN_MS = 30_000;
const COOLDOWN_MAX_SITES = 5000;

/**
 * Output-drop detection (docs/api-contract.md "Alerts & analysis"). Per inverter of the site it compares local day D =
 * today (and, unless today already breached, D-1) with the trailing 7-day mean of the same slots via
 * `inverterTrailingComparison`. `unavailable` (incl. `regenerating`) never alerts. The site's generation state + revision is read
 * BEFORE and AFTER the comparisons and a result is accepted only when both reads are `ready` with the same revision (a
 * regeneration finishing mid-read can leave mixed history marked ok). Bounded: <= 2 comparisons per inverter, synchronous.
 */
@Injectable()
export class AlertDetectionService {
  /** Mutable only so tests can switch the cooldown off; production uses DETECT_COOLDOWN_MS. */
  cooldownMs = DETECT_COOLDOWN_MS;
  /** Wall clock for throttling only (cooldown never uses org time: a frozen demo_now would never expire it). Tests may replace it. */
  wall: () => number = () => Date.now();
  private readonly lastRun = new Map<string, { at: number; revision: number; evaluatedAt: string; skipped: DetectSkip[] }>();
  /** Concurrent detections of one (org, site) share ONE evaluation. */
  private readonly inflight = new Map<string, Promise<DetectResult>>();

  constructor(private readonly ds: DataSource, private readonly clock: Clock, private readonly cfg: AppConfig) {}

  async detectSite(actor: DetectActor, siteId: string): Promise<DetectResult> {
    const org = actor.organizationId;
    const site = await assertOwned(this.ds.manager, Site, siteId, org, 'Không tìm thấy công trình');
    if (site.telemetrySource === 'vendor') throw appError('CONFLICT', 'Phát hiện sụt giảm cần dữ liệu khoảng đo chuẩn hóa; chưa áp dụng cho snapshot từ hãng');
    if (site.status === 'ban_nhap') throw appError('CONFLICT', 'Công trình đang là bản nháp, chưa thể phát hiện cảnh báo');
    const key = `${org}:${siteId}`;
    const running = this.inflight.get(key);
    if (running) return running;
    const p = this.evaluate(actor, siteId).finally(() => this.inflight.delete(key));
    this.inflight.set(key, p);
    return p;
  }

  private async evaluate(actor: DetectActor, siteId: string): Promise<DetectResult> {
    const org = actor.organizationId;
    const threshold = this.cfg.alertDropThresholdPercent;
    const now = await this.clock.now(org);
    const today = localDateOf(now);
    const yesterday = addDays(today, -1);
    const before = await this.state(this.ds.manager, org, siteId);
    const prev = this.lastRun.get(`${org}:${siteId}`);
    // a re-arm (new revision) never serves the cached result
    if (prev && before.ready && prev.revision === before.revision && this.wall() - prev.at >= 0 && this.wall() - prev.at < this.cooldownMs) {
      const open = await this.ds.getRepository(Alert).find({ where: { organizationId: org, siteId, status: 'mo' }, order: { id: 'ASC' } });
      return { siteId, evaluatedAt: prev.evaluatedAt, thresholdPercent: threshold, created: [], updated: [], unchanged: await hydrateAlerts(this.ds, org, open), skipped: prev.skipped, cooldown: true, simulated: true };
    }
    const devices = await this.ds.getRepository(Device).find({ where: { organizationId: org, siteId, type: 'inverter' }, order: { id: 'ASC' } });
    const skipped: DetectSkip[] = [];
    const candidates: Candidate[] = [];
    const skip = (d: Device, date: string, reason: DetectSkip['reason']) => skipped.push({ deviceId: d.id, deviceCode: deviceCodeOf(d.serial), date, reason });

    if (!before.ready) {
      for (const d of devices) skip(d, today, 'regenerating');
    } else {
      for (const d of devices) {
        for (const date of [today, yesterday]) {
          const end = date === today ? now : dayEnd(date);
          const cmp = await this.compare(org, d.id, date, end);
          if (cmp.status !== 'ok' || cmp.changePercent === null) { skip(d, date, cmp.reason ?? 'baseline_incomplete'); continue; }
          const c = classifyDrop(cmp.changePercent, threshold);
          if (!c.breach) continue; // healthy window: keep looking at D-1
          candidates.push({ device: d, date, end, cmp, dropPct: c.dropPct, severity: c.severity });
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

    const stateRejected = skipped.some((x) => x.reason === 'state_changed' || x.reason === 'regenerating');
    const written = await this.ds.transaction(async (m) => {
      const w = await this.persist(m, actor, siteId, candidates, threshold, now, before.revision);
      // The org's "Cập nhật" time, in the same transaction as the alerts: the run's clock time, never moved backwards.
      if (!w.stale && !stateRejected) await m.query('UPDATE `organizations` SET `last_detection_at` = ? WHERE `id` = ? AND (`last_detection_at` IS NULL OR `last_detection_at` < ?)', [now, org, now]);
      return w;
    });
    const rejected = written.stale || stateRejected;
    if (!rejected) {
      if (this.lastRun.size >= COOLDOWN_MAX_SITES) for (const [k, v] of this.lastRun) if (this.wall() - v.at >= this.cooldownMs || this.lastRun.size >= COOLDOWN_MAX_SITES) this.lastRun.delete(k);
      this.lastRun.set(`${org}:${siteId}`, { at: this.wall(), revision: before.revision, evaluatedAt: now.toISOString(), skipped });
    }
    const [created, updated, unchanged] = await Promise.all([written.created, written.updated, written.unchanged].map((rows) => hydrateAlerts(this.ds, org, rows)));
    return { siteId, evaluatedAt: now.toISOString(), thresholdPercent: threshold, created, updated, unchanged, skipped, simulated: true };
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

  private async persist(m: EntityManager, actor: DetectActor, siteId: string, cands: Candidate[], threshold: number, now: Date, revision: number) {
    const out = { created: [] as Alert[], updated: [] as Alert[], unchanged: [] as Alert[], stale: false };
    if (!cands.length) return out;
    await lockOwned(m, Site, siteId, actor.organizationId, 'Không tìm thấy công trình'); // serialise concurrent detections of one site
    const repo = m.getRepository(Alert);
    for (const c of cands) {
      const key = { organizationId: actor.organizationId, siteId, deviceId: c.device.id, type: ALERT_TYPE, windowDate: c.date };
      const code = deviceCodeOf(c.device.serial);
      const values = {
        severity: c.severity, simRevision: revision, windowEnd: c.end, thresholdPct: String(threshold), dropPct: c.dropPct.toFixed(2),
        baselineValue: round(c.cmp.trailingAvgKwh, 3).toFixed(3), currentValue: round(c.cmp.currentKwh, 3).toFixed(3), unit: 'kWh',
        expectedSlots: c.cmp.expectedSlots, currentSlots: c.cmp.currentSlots, baselineDays: c.cmp.baselineDays,
        detail: { type: 'output_drop' as const, dropPercent: c.dropPct, baselineDays: c.cmp.baselineDays },
        title: 'Sản lượng giảm bất thường', description: `Sản lượng ${code} giảm bất thường (-${c.dropPct.toFixed(1).replace('.', ',')} %) so với mức trung bình 7 ngày.`,
      };
      const existing = await repo.findOne({ where: key, withDeleted: true });
      if (!existing) {
        out.created.push(await repo.save(repo.create({ ...key, ...values, status: 'mo', detectedAt: now, lastDetectedAt: now, fixtureKey: null, simulated: true, createdBy: actor.userId, updatedBy: actor.userId })));
        continue;
      }
      if (existing.deletedAt || existing.status !== 'mo') { out.unchanged.push(existing); continue; }
      // Ordering: a newer simulation revision always wins (whatever the clock); an OLDER revision is rejected; within the same
      // revision the later evaluation wins (an older clock never moves the alert backwards).
      if (revision < existing.simRevision || (revision === existing.simRevision && now.getTime() < existing.lastDetectedAt.getTime())) { out.unchanged.push(existing); out.stale = true; continue; }
      const changed = existing.dropPct !== values.dropPct || existing.baselineValue !== values.baselineValue || existing.currentValue !== values.currentValue || existing.severity !== values.severity || existing.currentSlots !== values.currentSlots;
      const newerRevision = revision > existing.simRevision;
      await repo.update({ id: existing.id, organizationId: actor.organizationId }, changed || newerRevision ? { ...values, lastDetectedAt: now, updatedBy: actor.userId } : { lastDetectedAt: now });
      const fresh = await repo.findOneByOrFail({ id: existing.id, organizationId: actor.organizationId });
      (changed ? out.updated : out.unchanged).push(fresh);
    }
    return out;
  }
}
