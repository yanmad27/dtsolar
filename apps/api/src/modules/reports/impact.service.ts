import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import type { ImpactMetric, ImpactMetrics, ImpactPeriod, ImpactSource, ImpactSurveyItem, ImpactUnit } from '@dt/shared';
import type { AuthUser } from '../../common/decorators';
import { appError } from '../../core/errors';
import { Clock } from '../../core/clock';
import { addDays, daysBetween, isValidDate, localDateOf, localDayStart, sqlDateTime } from '../telemetry/time';
import { COST_FORMULA, PLATFORMS_FORMULA, STAFF_HOURS_FORMULA, estimateCostVnd, estimateStaffHours } from './impact-formulas';

const SOURCES = new Set<string>(['measured', 'estimated', 'mock']);
const UNITS = new Set<string>(['site', 'platform', 'incident', 'ticket', 'hour', 'vnd', 'percent', 'business']);
const DEFAULT_DAYS = 30;
const MAX_DAYS = 400;

/** Tenant impact metrics for `[from, to)` (VN days). Default: the 30 VN days ending today on the org clock. Everything is scoped by the JWT org. */
@Injectable()
export class ImpactService {
  constructor(private readonly ds: DataSource, private readonly clock: Clock) {}

  private async period(org: string, q: { from?: string; to?: string }): Promise<{ p: ImpactPeriod; from: Date; to: Date }> {
    if (!!q.from !== !!q.to) throw appError('VALIDATION', 'Cần cung cấp cả ngày bắt đầu và ngày kết thúc');
    let f: string; let t: string;
    if (q.from && q.to) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(q.from) || !/^\d{4}-\d{2}-\d{2}$/.test(q.to) || !isValidDate(q.from) || !isValidDate(q.to)) throw appError('VALIDATION', 'Ngày không hợp lệ (YYYY-MM-DD)');
      f = q.from; t = q.to;
      const n = daysBetween(f, t);
      if (n < 1) throw appError('VALIDATION', 'Khoảng thời gian không hợp lệ');
      if (n > MAX_DAYS) throw appError('VALIDATION', 'Khoảng thời gian quá dài');
    } else {
      const today = localDateOf(await this.clock.now(org));
      t = addDays(today, 1); f = addDays(t, -DEFAULT_DAYS);
    }
    const from = localDayStart(f); const to = localDayStart(t);
    return { p: { from: from.toISOString(), to: to.toISOString(), days: daysBetween(f, t) }, from, to };
  }

  async get(u: AuthUser, q: { from?: string; to?: string } = {}): Promise<ImpactMetrics> {
    const org = u.organizationId;
    const { p, from, to } = await this.period(org, q);
    const [f, t] = [sqlDateTime(from), sqlDateTime(to)];
    const one = async (sql: string, params: unknown[]): Promise<Record<string, string | null>> => ((await this.ds.query(sql, params)) as Record<string, string | null>[])[0] ?? {};
    // Sites: non-draft, created before `to`, alive during the window (deleted_at NULL or >= from). `sitesManaged` is the snapshot at `to`
    // (not deleted) of NON-simulated sites; simulated ones are reported separately. Active days per site (stopped sites excluded) feed the estimates.
    const siteRows = (await this.ds.query("SELECT telemetry_source AS src, connector_vendor AS vendor, status, created_at AS c, deleted_at AS d FROM sites WHERE organization_id = $1 AND status <> 'ban_nhap' AND (created_at < $2 OR ($4::boolean AND telemetry_source = 'vendor' AND deleted_at IS NULL AND created_at <= now())) AND (deleted_at IS NULL OR deleted_at >= $3)", [org, t, f, to.getTime() >= (await this.clock.now(org)).getTime()])) as { src: string; vendor: string | null; status: string; c: Date; d: Date | null }[];
    let nSites = 0; let nSimulated = 0; let activeDays = 0; const vendors = new Set<string>();
    for (const r of siteRows) {
      const live = r.d === null || r.d >= to;
      const real = r.src !== 'simulated';
      if (live && real) nSites++;
      if (live && !real) nSimulated++;
      if (r.status === 'ngung_hoat_dong') continue;
      if (real && live && r.vendor) vendors.add(r.vendor);
      const start = Math.max(new Date(r.c).getTime(), from.getTime()); const end = Math.min(r.d ? new Date(r.d).getTime() : to.getTime(), to.getTime());
      activeDays += Math.max(0, end - start) / 86_400_000;
    }
    const incidents = await one('SELECT COUNT(*) AS n FROM alerts WHERE organization_id = $1 AND deleted_at IS NULL AND detected_at >= $2 AND detected_at < $3', [org, f, t]);
    // Tickets completed in the window; resolve time = last `hoan_thanh` event minus the `created` event (fallbacks: completed_at / created_at).
    const tk = await one(
      `SELECT COUNT(*) AS n, AVG(GREATEST(0, EXTRACT(EPOCH FROM (c.end_at - c.start_at)))) AS secs FROM (
         SELECT COALESCE((SELECT MIN(e.created_at) FROM ticket_events e WHERE e.organization_id = t.organization_id AND e.ticket_id = t.id AND e.type = 'created'), t.created_at) AS start_at,
                COALESCE((SELECT MAX(e.created_at) FROM ticket_events e WHERE e.organization_id = t.organization_id AND e.ticket_id = t.id AND e.to_status = 'hoan_thanh'), t.completed_at) AS end_at
           FROM tickets t WHERE t.organization_id = $1 AND t.deleted_at IS NULL AND t.completed_at >= $2 AND t.completed_at < $3) c`, [org, f, t]);
    const nInc = Number(incidents.n ?? 0); const nTk = Number(tk.n ?? 0);
    const m = (value: number | null, unit: ImpactUnit, source: ImpactSource, formula: string | null = null): ImpactMetric => ({ value, unit, source, period: p, formula });
    const hours = estimateStaffHours(activeDays, nInc);
    const survey = ((await this.ds.query('SELECT item_key, label, value, unit, source, sample_size FROM impact_survey_items WHERE organization_id = $1 AND deleted_at IS NULL ORDER BY sort_order, id', [org])) as
      { item_key: string; label: string; value: string; unit: ImpactUnit; source: ImpactSource; sample_size: number | null }[])
      .map((r): ImpactSurveyItem => ({ key: r.item_key, label: r.label, value: Number(r.value), unit: UNITS.has(r.unit) ? r.unit : 'percent', source: SOURCES.has(r.source) ? r.source : 'mock', sampleSize: r.sample_size }));
    return {
      period: p,
      sitesManaged: m(nSites, 'site', 'measured'),
      simulatedSites: m(nSimulated, 'site', 'mock'),
      incidentsDetected: m(nInc, 'incident', 'measured'),
      ticketsCompleted: m(nTk, 'ticket', 'measured'),
      meanTimeToResolveHours: m(tk.secs == null ? null : Math.round((Number(tk.secs) / 3600) * 10) / 10, 'hour', 'measured'),
      platformsReplaced: m(vendors.size, 'platform', 'estimated', PLATFORMS_FORMULA),
      staffHoursSaved: m(hours, 'hour', 'estimated', STAFF_HOURS_FORMULA),
      costSavedVnd: m(estimateCostVnd(hours), 'vnd', 'estimated', COST_FORMULA),
      survey,
    };
  }
}
