import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import type { DashboardData } from '@dt/shared';
import type { AuthUser } from '../../common/decorators';
import { appError } from '../../core/errors';
import { AlertsService } from '../alerts/alerts.service';
import { DemoSummariesService } from '../demo-summaries/demo-summaries.service';
import { TicketsService } from '../tickets/tickets.service';
import { round } from '../telemetry/energy';
import { Clock } from '../../core/clock';
import { addDays, isValidDate, localDateOf, localDayStart } from '../telemetry/time';

const MAX_DAYS = 400;

interface DayRow { day: string; e: string; ref: string }
interface SeriesS1 { days: string[]; mwh: number[]; prPct: number[]; totalMwh: number; previousTotalMwh?: number; deltaPct?: number }
interface AiS4 { siteName?: string; headline: string; body: string; recommendation: string }

/** vi-VN decimal comma, 1 digit ("82,3"). */
const pctLabel = (n: number, d: number): string => (d > 0 ? ((n / d) * 100).toFixed(1).replace('.', ',') : '0,0');

/**
 * Tenant dashboard for a window `[from, to)` (default: the org's 7 VN days ending today). Snapshot figures (customers, sites,
 * capacity, open incidents, donut) are taken at min(to - 1ms, org now) and, for `previous`, at the start of the window; the
 * previous window has the same length and ends at `from`. Production is a flow per VN day (capped at org now). On a demo org's
 * default W7 window the authored summaries S1-S4 override their figures (flagged in `authored`); everything else is domain data.
 */
@Injectable()
export class DashboardService {
  constructor(private readonly alerts: AlertsService, private readonly tickets: TicketsService, private readonly ds: DataSource, private readonly clock: Clock, private readonly demo: DemoSummariesService) {}

  /** Snapshot cutoff (DB time for real-clock orgs, see Clock.snapshotNow); stubs that only define `now` keep working. */
  private snapshotNow(org: string): Promise<Date> { return typeof this.clock.snapshotNow === 'function' ? this.clock.snapshotNow(org) : this.clock.now(org); }

  private window(w: { from?: string; to?: string }, now: Date): { from: Date; to: Date } {
    if (!!w.from !== !!w.to) throw appError('VALIDATION', 'Cần cung cấp cả ngày bắt đầu và ngày kết thúc');
    if (!w.from || !w.to) { const today = localDateOf(now); return { from: localDayStart(addDays(today, -6)), to: localDayStart(addDays(today, 1)) }; }
    const bound = (v: string): Date => {
      if (!isValidDate(v.slice(0, 10))) throw appError('VALIDATION', 'Ngày không hợp lệ');
      const d = /^\d{4}-\d{2}-\d{2}$/.test(v) ? localDayStart(v) : new Date(v);
      if (Number.isNaN(d.getTime())) throw appError('VALIDATION', 'Ngày không hợp lệ');
      if (d.getTime() !== localDayStart(localDateOf(d)).getTime()) throw appError('VALIDATION', 'Mốc thời gian phải là 00:00 giờ Việt Nam');
      return d;
    };
    const from = bound(w.from); const to = bound(w.to);
    if (to <= from) throw appError('VALIDATION', 'Khoảng thời gian không hợp lệ');
    if (to.getTime() - from.getTime() > MAX_DAYS * 86_400_000) throw appError('VALIDATION', 'Khoảng thời gian quá dài');
    return { from, to };
  }

  async get(u: AuthUser, q: { from?: string; to?: string } = {}): Promise<DashboardData> {
    const org = u.organizationId;
    const now = await this.snapshotNow(org);
    const { from, to } = this.window(q, now);
    const prevFrom = new Date(from.getTime() - (to.getTime() - from.getTime()));
    // Snapshot cap (as F6): created_at <= now, deletion judged at min(to - 1ms, now); previous at min(from, now + 1ms)
    const demoNow = typeof this.clock.demoNow === 'function' ? await this.clock.demoNow(org) : null;
    const asOf = new Date(Math.min(to.getTime() - 1, now.getTime()));
    const prevEnd = new Date(Math.min(from.getTime(), now.getTime() + 1));
    const firstDay = localDateOf(from);
    const lastDay = [localDateOf(new Date(to.getTime() - 1)), localDateOf(now)].sort()[0];
    const authoredWin = demoNow !== null && (await this.demo.isDefaultW7Window(org, from, to));
    const sum = async <T>(metric: string): Promise<T | null> => (authoredWin ? this.demo.find<T>(org, 'dashboard', metric, 'org', 'W7') : null);

    const [snap, al, tk, tel, s1, s2, s3, s4] = await Promise.all([
      this.snapshots(org, asOf, to, now, prevEnd), this.alerts.dashboard(org), this.tickets.summary(u),
      this.production(org, firstDay, lastDay, localDateOf(prevFrom), [addDays(firstDay, -1), localDateOf(now)].sort()[0]),
      sum<SeriesS1>('production.series'), sum<Record<string, string>>('siteStatus.labels'), sum<{ previous?: number }>('kpi.openIncidents.previous'), sum<AiS4>('ai.suggestion'),
    ]);
    const plantStatus = snap.status;
    const total = snap.cur.plants;
    const authored = { openIncidentsPrevious: false, production: false, plantStatusLabels: false, aiSuggestion: false };
    const previousKpis = { ...snap.prev };
    if (typeof s3?.previous === 'number') { previousKpis.openIncidents = s3.previous; authored.openIncidentsPrevious = true; }
    let labels = { hoat_dong: pctLabel(plantStatus.hoat_dong, total), giam_hieu_suat: pctLabel(plantStatus.giam_hieu_suat, total), su_co: pctLabel(plantStatus.su_co, total) };
    if (s2) { labels = { hoat_dong: s2.dang_hoat_dong ?? labels.hoat_dong, giam_hieu_suat: s2.giam_hieu_suat ?? labels.giam_hieu_suat, su_co: s2.su_co ?? labels.su_co }; authored.plantStatusLabels = true; }
    let { production, totalEnergyMwh, prAvgPercent, totalEnergyPrevMwh } = tel;
    let deltaPct: number | null = totalEnergyPrevMwh && totalEnergyPrevMwh > 0 ? round(((totalEnergyMwh - totalEnergyPrevMwh) / totalEnergyPrevMwh) * 100, 1) : null;
    let hasData = tel.telemetry.hasData;
    if (s1 && Array.isArray(s1.days) && s1.days.length === s1.mwh?.length) {
      production = s1.days.map((date, i) => ({ date, energyMwh: s1.mwh[i], prPercent: s1.prPct?.[i] ?? 0 }));
      totalEnergyMwh = s1.totalMwh;
      prAvgPercent = s1.prPct?.length ? round(s1.prPct.reduce((a, b) => a + b, 0) / s1.prPct.length, 1) : prAvgPercent;
      totalEnergyPrevMwh = s1.previousTotalMwh ?? totalEnergyPrevMwh;
      deltaPct = s1.deltaPct ?? (totalEnergyPrevMwh ? round(((totalEnergyMwh - totalEnergyPrevMwh) / totalEnergyPrevMwh) * 100, 1) : null);
      hasData = true; authored.production = true;
    }
    let aiSuggestion = al.aiSuggestion;
    // S4 is served only when its site (by name) has an open alert to hang the analysis actions on; else the domain suggestion stays
    const s4Alert = s4 && s4.siteName ? (await this.ds.query(
      "SELECT a.id AS id, a.site_id AS siteId FROM alerts a JOIN sites s ON s.id = a.site_id AND s.organization_id = a.organization_id AND s.deleted_at IS NULL WHERE a.organization_id = ? AND s.name = ? AND a.status = 'mo' AND a.deleted_at IS NULL ORDER BY a.detected_at DESC, a.id DESC LIMIT 1", [org, s4.siteName]))[0] as { id: string; siteId: string } | undefined : undefined;
    if (s4 && s4Alert) {
      const same = aiSuggestion?.alertId === String(s4Alert.id);
      aiSuggestion = { alertId: String(s4Alert.id), siteId: String(s4Alert.siteId), analysisId: same ? aiSuggestion?.analysisId : undefined, fixtureKey: same ? aiSuggestion?.fixtureKey : undefined, headline: s4.headline, detail: s4.body, recommendation: s4.recommendation, siteName: s4.siteName, authored: true };
      authored.aiSuggestion = true;
    }
    const kpis = { ...snap.cur, openIncidents: snap.cur.openIncidents };
    return {
      today: localDateOf(now), kpis, plantStatus, plantStatusLabels: labels,
      production, totalEnergyMwh, prAvgPercent, totalEnergyPrevMwh, totalEnergyDeltaPct: deltaPct,
      telemetry: { hasData, lastSampleAt: tel.telemetry.lastSampleAt },
      range: { from: from.toISOString(), to: to.toISOString(), previousFrom: prevFrom.toISOString() },
      previous: { kpis: previousKpis, totalEnergyMwh: totalEnergyPrevMwh, prAvgPercent: tel.prevPr },
      authored, simulated: hasData || al.recentAlerts.length > 0, recentAlerts: al.recentAlerts, aiSuggestion,
      tickets: { open: tk.open, inProgress: tk.inProgress, overdue: tk.overdue, completedThisWeek: tk.completedThisWeek },
    };
  }

  /** Snapshot counts (no history tables: deletions via `deleted_at`, creation via `created_at`, current alert/site status). */
  private async snapshots(org: string, asOf: Date, until: Date, now: Date, prevEnd: Date) {
    const cur = 'created_at < ? AND created_at <= ? AND (deleted_at IS NULL OR deleted_at > ?)';
    const prev = 'created_at < ? AND (deleted_at IS NULL OR deleted_at >= ?)';
    const siteSql = (p: string) => `SELECT status, COUNT(*) AS n FROM sites WHERE organization_id = ? AND status <> 'ban_nhap' AND ${p} GROUP BY status`;
    const custSql = (p: string) => `SELECT COUNT(*) AS n FROM customers WHERE organization_id = ? AND ${p}`;
    const alertSql = (p: string) => `SELECT COUNT(*) AS n FROM alerts a WHERE a.organization_id = ? AND a.status = 'mo' AND ${p} AND a.site_id IN (SELECT s.id FROM sites s WHERE s.organization_id = a.organization_id AND s.deleted_at IS NULL)`;
    // capacity is summed and rounded by MySQL (exact DECIMAL), never by adding JS floats
    const capSql = (p: string) => `SELECT ROUND(COALESCE(SUM(capacity_kwp), 0) / 1000, 2) AS mwp FROM sites WHERE organization_id = ? AND status <> 'ban_nhap' AND ${p}`;
    const [sc, sp, cc, cp, ac, ap, kc, kp] = await Promise.all([
      this.ds.query(siteSql(cur), [org, until, now, asOf]), this.ds.query(siteSql(prev), [org, prevEnd, prevEnd]),
      this.ds.query(custSql(cur), [org, until, now, asOf]), this.ds.query(custSql(prev), [org, prevEnd, prevEnd]),
      this.ds.query(alertSql('a.detected_at < ? AND a.detected_at <= ? AND (a.deleted_at IS NULL OR a.deleted_at > ?)'), [org, until, now, asOf]), this.ds.query(alertSql('a.detected_at < ? AND (a.deleted_at IS NULL OR a.deleted_at >= ?)'), [org, prevEnd, prevEnd]),
      this.ds.query(capSql(cur), [org, until, now, asOf]), this.ds.query(capSql(prev), [org, prevEnd, prevEnd]),
    ]) as { status?: string; n: string; mwp?: string }[][];
    const tot = (rows: typeof sc, cap: typeof sc) => ({ plants: rows.reduce((a, r) => a + Number(r.n), 0), capacityMwp: Number(cap[0]?.mwp ?? 0) });
    const by = (st: string) => Number(sc.find((r) => r.status === st)?.n ?? 0);
    return {
      cur: { customers: Number(cc[0]?.n ?? 0), ...tot(sc, kc), openIncidents: Number(ac[0]?.n ?? 0) },
      prev: { customers: Number(cp[0]?.n ?? 0), ...tot(sp, kp), openIncidents: Number(ap[0]?.n ?? 0) },
      status: { hoat_dong: by('dang_hoat_dong'), giam_hieu_suat: by('giam_hieu_suat'), su_co: by('su_co') },
    };
  }

  /** VN-day production of `[from..last]` (days after org now excluded by the caller) and the previous window's total. PR = Σ energy / Σ(kWp × irradiation) (energy-weighted, NaN-safe). */
  private async production(org: string, from: string, last: string, prevFrom: string, prevLast: string) {
    const live = "JOIN `sites` s ON s.`id` = d.`site_id` AND s.`organization_id` = ? AND s.`deleted_at` IS NULL AND s.`status` <> 'ban_nhap'";
    const rows: DayRow[] = from > last ? [] : await this.ds.query(
      `SELECT DATE_FORMAT(d.\`day\`, '%Y-%m-%d') AS day, SUM(d.\`energy_kwh\`) AS e, SUM(s.\`capacity_kwp\` * d.\`irradiation_kwh_m2\`) AS ref FROM \`telemetry_daily\` d ${live} WHERE d.\`organization_id\` = ? AND d.\`day\` BETWEEN ? AND ? GROUP BY d.\`day\` ORDER BY d.\`day\``,
      [org, org, from, last],
    );
    const pr = (e: number, ref: number): number | null => (ref > 0 && Number.isFinite(e / ref) ? (e / ref) * 100 : null);
    const sums = async (a: string, b: string) => (await this.ds.query(
      `SELECT SUM(d.\`energy_kwh\`) AS e, SUM(s.\`capacity_kwp\` * d.\`irradiation_kwh_m2\`) AS ref, COUNT(DISTINCT d.\`day\`) AS days FROM \`telemetry_daily\` d ${live} WHERE d.\`organization_id\` = ? AND d.\`day\` BETWEEN ? AND ?`, [org, org, a, b]))[0] as { e: string | null; ref: string | null; days: string };
    const [curSum, prevSum] = await Promise.all([from > last ? Promise.resolve({ e: null, ref: null, days: '0' }) : sums(from, last), sums(prevFrom, prevLast)]);
    const production = rows.flatMap((r) => { const p = pr(Number(r.e), Number(r.ref)); return p === null ? [] : [{ date: r.day, energyMwh: round(Number(r.e) / 1000, 2), prPercent: round(p, 1) }]; });
    const eSum = Number(curSum.e ?? 0);
    const prevPr = pr(Number(prevSum.e ?? 0), Number(prevSum.ref ?? 0));
    const last_ = (await this.ds.query('SELECT MAX(`recorded_at`) AS t FROM `telemetry_samples` WHERE `organization_id` = ?', [org]))[0]?.t as Date | null | undefined;
    return {
      production,
      totalEnergyMwh: production.length ? round(eSum / 1000, 2) : 0,
      prAvgPercent: production.length && pr(eSum, Number(curSum.ref ?? 0)) !== null ? round(pr(eSum, Number(curSum.ref ?? 0)) as number, 1) : null,
      totalEnergyPrevMwh: Number(prevSum.days) > 0 ? round(Number(prevSum.e ?? 0) / 1000, 2) : null,
      prevPr: Number(prevSum.days) > 0 && prevPr !== null ? round(prevPr, 1) : null,
      telemetry: { hasData: production.length > 0, lastSampleAt: last_ ? new Date(last_).toISOString() : null },
    };
  }
}
