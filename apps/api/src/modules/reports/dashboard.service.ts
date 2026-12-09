import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import type { DashboardData } from '@dt/shared';
import type { AuthUser } from '../../common/decorators';
import { DemoService } from '../../demo/demo.service';
import { CustomersService } from '../customers/customers.service';
import { SitesService } from '../sites/sites.service';
import { round } from '../telemetry/energy';
import { Clock } from '../telemetry/telemetry.clock';
import { addDays, localDateOf } from '../telemetry/time';

const DEMO_ORG = 'DTSOLAR';
const WINDOW_DAYS = 7;

interface DayRow { day: string; e: string; ref: string }

/**
 * Tenant dashboard. Customers and sites (count, capacity, status) are real MySQL rows for every org; production and PR
 * come from the simulated `telemetry_daily` aggregates of THIS org's sites (inverter energy only). An org without
 * telemetry gets an honest empty state (`production: []`, `telemetry.hasData: false`). TRANSITIONAL: alerts/AI hint
 * of the is_demo DTSOLAR org still come from the in-memory demo data until D5/D6.
 */
@Injectable()
export class DashboardService {
  constructor(private readonly demo: DemoService, private readonly customers: CustomersService, private readonly sites: SitesService, private readonly ds: DataSource, private readonly clock: Clock) {}

  async get(u: AuthUser): Promise<DashboardData> {
    const now = this.clock.now();
    const [customers, sites, tel] = await Promise.all([this.customers.count(u.organizationId), this.sites.summary(u), this.telemetry(u.organizationId, now)]);
    const plantStatus = { hoat_dong: sites.byStatus.dang_hoat_dong, giam_hieu_suat: sites.byStatus.giam_hieu_suat, su_co: sites.byStatus.su_co };
    const kpis = { customers, plants: sites.total, capacityMwp: sites.capacityMwp, openIncidents: 0 };
    const base = { today: localDateOf(now), kpis, plantStatus, ...tel };
    if (u.isDemo && u.organizationCode === DEMO_ORG) {
      const { openIncidents, aiSuggestion: ai, ...d } = this.demo.dashboard(u);
      const { siteSlug, ...hint } = ai;
      const siteId = await this.sites.idBySlug(u, siteSlug); // never a slug: the real decimal id or no hint at all
      return { ...base, ...d, simulated: true, kpis: { ...kpis, openIncidents }, aiSuggestion: siteId ? { ...hint, siteId } : null };
    }
    return { ...base, simulated: tel.telemetry.hasData, recentAlerts: [], aiSuggestion: null };
  }

  /** Last 7 local days (UTC+7, today included) vs the 7 before. PR = Σ energy / Σ(kWp × irradiation) (energy-weighted, NaN-safe). */
  private async telemetry(org: string, now: Date) {
    const today = localDateOf(now);
    const from = addDays(today, -(WINDOW_DAYS - 1));
    const prevFrom = addDays(from, -WINDOW_DAYS);
    const rows: DayRow[] = await this.ds.query(
      "SELECT DATE_FORMAT(d.`day`, '%Y-%m-%d') AS day, SUM(d.`energy_kwh`) AS e, SUM(s.`capacity_kwp` * d.`irradiation_kwh_m2`) AS ref FROM `telemetry_daily` d JOIN `sites` s ON s.`id` = d.`site_id` AND s.`organization_id` = ? AND s.`deleted_at` IS NULL WHERE d.`organization_id` = ? AND d.`day` BETWEEN ? AND ? GROUP BY d.`day` ORDER BY d.`day`",
      [org, org, prevFrom, today],
    );
    const pr = (e: number, ref: number): number | null => (ref > 0 && Number.isFinite(e / ref) ? (e / ref) * 100 : null);
    // window totals are summed in SQL as DECIMAL (no per-day rounding before totals); rounding only at the response boundary
    const sums = async (a: string, b: string) => (await this.ds.query(
      'SELECT SUM(d.`energy_kwh`) AS e, SUM(s.`capacity_kwp` * d.`irradiation_kwh_m2`) AS ref, COUNT(DISTINCT d.`day`) AS days FROM `telemetry_daily` d JOIN `sites` s ON s.`id` = d.`site_id` AND s.`organization_id` = ? AND s.`deleted_at` IS NULL WHERE d.`organization_id` = ? AND d.`day` BETWEEN ? AND ?', [org, org, a, b]))[0] as { e: string | null; ref: string | null; days: string };
    const [curSum, prevSum] = await Promise.all([sums(from, today), sums(prevFrom, addDays(from, -1))]);
    const cur = rows.filter((r) => r.day >= from);
    const production = cur.flatMap((r) => { const p = pr(Number(r.e), Number(r.ref)); return p === null ? [] : [{ date: r.day, energyMwh: round(Number(r.e) / 1000, 2), prPercent: round(p, 1) }]; });
    const eSum = Number(curSum.e ?? 0);
    const refSum = Number(curSum.ref ?? 0);
    const last = (await this.ds.query('SELECT MAX(`recorded_at`) AS t FROM `telemetry_samples` WHERE `organization_id` = ?', [org]))[0]?.t as Date | null | undefined;
    return {
      production,
      totalEnergyMwh: production.length ? round(eSum / 1000, 2) : 0,
      prAvgPercent: production.length && pr(eSum, refSum) !== null ? round(pr(eSum, refSum) as number, 1) : null,
      totalEnergyPrevMwh: Number(prevSum.days) > 0 ? round(Number(prevSum.e ?? 0) / 1000, 2) : null,
      telemetry: { hasData: production.length > 0, lastSampleAt: last ? new Date(last).toISOString() : null },
    };
  }
}
