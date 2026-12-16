import { VendorMonitoringService } from '../integrations/vendor-monitoring.service';
import { Injectable, Logger, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import type {
  DayCurvePoint, DeviceHealth, ListResponse, MonitoringEventSeverity, SiteDayWeatherDto, SiteDaySummaryDto, SiteDeviceDto, SiteEventDto, SiteEventsSummary, SiteEventType,
  ConnectorVendor, MonitoringEvent, MonitoringInverter, MonitoringKpis, MonitoringPoint, MonitoringRange, MonitoringWeather, SiteMonitoringDto,
} from '@dt/shared';
import type { AuthUser } from '../../common/decorators';
import { appError } from '../../core/errors';
import { TenantCrudService } from '../../core/tenant-crud.service';
import { Site } from '../../database/entities/site.entity';
import { changePercent, instantPrPercent, performanceRatioPercent, round } from '../telemetry/energy';
import { Clock } from '../../core/clock';
import { envelope, resolvePage, type PageQuery } from '../../core/pagination';
import { DemoSummariesService } from '../demo-summaries/demo-summaries.service';
import { windDirectionAt } from '../telemetry/sim-model';
import { resolveDayWindow } from './monitoring-window';
import { parseCapacity, parseCurve, parseEvents, parseToday, parseWeather } from './authored-shapes';
import {
  addDays, daysBetween, SLOT_HOURS, isValidDate, localDateOf, localDayStart, localHHmm, monthEnd, monthStart, sqlDateTime, yearEnd, yearStart,
} from '../telemetry/time';

/** Inverter temperature (°C) at or above which a "temperature_high" event is shown (matches the 75 °C vendor warning minus margin). */
export const TEMP_HIGH_C = 70;
const n = (v: unknown): number => Number(v ?? 0);
const nn = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v));

interface Period { range: MonitoringRange; key: string; from: string; to: string }

/** Parses/validates `range` + `date` into a local-date period. Throws 400 (Vietnamese) for anything that is not a real date. */
export function resolvePeriod(range: MonitoringRange, date: string | undefined, today: string): Period {
  const bad = () => appError('VALIDATION', 'Ngày không hợp lệ');
  const d = date ?? today;
  if (range === 'day') {
    if (!isValidDate(d)) throw bad();
    return { range, key: d, from: d, to: d };
  }
  if (range === 'month') {
    const full = d.length === 7 ? `${d}-01` : d;
    if (d.length === 4 || !isValidDate(full)) throw bad();
    return { range, key: full.slice(0, 7), from: monthStart(full), to: monthEnd(full) };
  }
  const full = d.length === 4 ? `${d}-01-01` : d.length === 7 ? `${d}-01` : d;
  if (!isValidDate(full) || Number(full.slice(0, 4)) < 2000 || Number(full.slice(0, 4)) > 2100) throw bad();
  return { range, key: full.slice(0, 4), from: yearStart(full), to: yearEnd(full) };
}
/** Previous equal-length window: month -> previous month, year -> previous year, same number of elapsed days. */
function previousWindow(p: Period, elapsedDays: number): { from: string; to: string } | null {
  if (elapsedDays <= 0) return null;
  const from = p.range === 'month' ? monthStart(addDays(p.from, -1)) : `${Number(p.from.slice(0, 4)) - 1}-01-01`;
  return { from, to: addDays(from, elapsedDays - 1) };
}
const conditionOf = (cloud: number) => (cloud < 20 ? 'Nắng' : cloud < 40 ? 'Ít mây' : cloud < 65 ? 'Nhiều mây' : 'U ám');

@Injectable()
export class MonitoringService extends TenantCrudService<Site> {
  protected readonly notFoundMessage = 'Không tìm thấy công trình';
  protected readonly alias = 's';
  private readonly log = new Logger(MonitoringService.name);
  constructor(@InjectRepository(Site) repo: Repository<Site>, private readonly clock: Clock, private readonly demo: DemoSummariesService, @Optional() private readonly vendor?: VendorMonitoringService) { super(repo); }

  /** Vendor (real-data) sites always use the real clock, so the default day is the real current day; simulated sites keep the org (demo) clock. */
  private nowFor(org: string, site: Site): Promise<Date> | Date { return site.telemetrySource === 'vendor' ? new Date() : this.clock.now(org); }

  private q<T = Record<string, unknown>>(sql: string, params: unknown[]): Promise<T[]> { return this.repo.manager.query(sql, params) as Promise<T[]>; }

  async get(u: AuthUser, siteId: string, range: MonitoringRange, date: string | undefined): Promise<SiteMonitoringDto> {
    const site = await this.monitoredSite(u, siteId);
    const now = await this.nowFor(u.organizationId, site);
    const today = localDateOf(now);
    const period = resolvePeriod(range, date, today);
    if (site.telemetrySource === 'vendor') return this.vendor!.get(u.organizationId, site, period);
    const org = u.organizationId;
    const cap = Number(site.capacityKwp);
    const ctx = { org, siteId: site.id, cap, now, today };

    const parts = range === 'day' ? await this.dayParts(ctx, period) : await this.aggregateParts(ctx, period);
    const ref = this.referenceTime(period, today, now);
    const [weather, inverters] = ref ? await Promise.all([this.weatherAt(ctx, ref), this.invertersAt(ctx, period, ref)]) : [null, await this.invertersAt(ctx, period, null)];
    const eventDay = range === 'day' ? period.key : today;
    const events = await this.events(ctx, eventDay, inverters);
    const temps = inverters.map((i) => i.temperatureC).filter((t): t is number => t !== null);
    const kpis: MonitoringKpis = {
      ...parts.kpis,
      inverterTempC: temps.length ? round(temps.reduce((a, b) => a + b, 0) / temps.length, 1) : null,
      inverterTempMaxC: temps.length ? round(Math.max(...temps), 1) : null,
    };
    return {
      simulated: true, timezone: 'UTC+7', range, date: period.key, today,
      site: { id: site.id, name: site.name, slug: site.slug, province: site.province, capacityKwp: cap, connectorVendor: site.connectorVendor, status: site.status },
      kpis, points: parts.points, weather, events, inverters, hasData: parts.points.length > 0,
      generating: ((await this.q<{ g: string }>('SELECT `generation_status` AS g FROM `site_simulations` WHERE `organization_id` = ? AND `site_id` = ?', [org, site.id]))[0]?.g) === 'pending',
    };
  }

  /** 404 for missing/foreign/malformed ids (before anything else is read) and for draft sites (`ban_nhap`). */
  private async monitoredSite(u: AuthUser, siteId: string): Promise<Site> {
    const site = await this.findOwned(u, siteId);
    if (site.status === 'ban_nhap') throw appError('NOT_FOUND', 'Công trình đang là bản nháp, chưa có dữ liệu giám sát');
    return site;
  }

  /** Authored (R2) value: only for an org WITH demo_now, only when `day` is the org-now VN day, only on an exact `day..day` row of this site. */
  private async authored<T>(org: string, siteId: string, day: string, metricKey: string, parse: (v: unknown) => T | null): Promise<T | null> {
    const demoNow = await this.clock.demoNow(org);
    if (!demoNow || localDateOf(demoNow) !== day) return null;
    const raw = await this.demo.find<unknown>(org, 'monitoring', metricKey, siteId, dayRangeKey(day));
    if (raw === null) return null;
    const v = parse(raw);
    if (v === null) this.log.warn(`Ignoring malformed authored monitoring value ${metricKey} (org ${org}, site ${siteId}, ${day})`);
    return v; // invalid = absent: the caller serves domain data
  }

  /** When "current" values (weather, inverter table, temperature) are read: now for today/month/year, noon for a past day, none for a future day. */
  private referenceTime(p: Period, today: string, now: Date): Date | null {
    if (p.range !== 'day') return now;
    if (p.key > today) return null;
    if (p.key === today) return now;
    return new Date(localDayStart(p.key).getTime() + 12 * 3_600_000);
  }

  private async dayParts(c: Ctx, p: Period) {
    const start = localDayStart(p.key);
    const end = new Date(start.getTime() + 86_400_000);
    const cutoff = c.now < end ? c.now : end; // day flows are capped at org now (a future day reads nothing)
    const cut = sqlDateTime(new Date(Math.min(cutoff.getTime(), end.getTime() - 1000)));
    const slotsSql = INVERTER_SLOTS_SQL;
    const [rows, wRows] = await Promise.all([
      this.q<{ t: Date; p: string; e: string }>(slotsSql, [c.org, c.org, c.siteId, sqlDateTime(start), cut]),
      this.q<{ t: Date; g: string }>('SELECT `recorded_at` AS t, `irradiance_wm2` AS g FROM `site_weather_samples` WHERE `organization_id` = ? AND `site_id` = ? AND `recorded_at` >= ? AND `recorded_at` <= ? ORDER BY `recorded_at`', [c.org, c.siteId, sqlDateTime(start), cut]),
    ]);
    const g = new Map(wRows.map((w) => [new Date(w.t).getTime(), n(w.g)]));
    const points: MonitoringPoint[] = rows.map((r) => {
      const t = new Date(r.t);
      const power = n(r.p);
      const irr = g.get(t.getTime()) ?? null;
      return { at: t.toISOString(), label: localHHmm(t), powerKw: round(power, 2), energyKwh: round(n(r.e), 3), irradianceWm2: irr, prPercent: irr === null ? null : roundOrNull(instantPrPercent(power, c.cap, irr), 1) };
    });
    // totals are summed in SQL as DECIMAL and converted once; rounding only happens at the response boundary
    const [tot, irr] = await Promise.all([
      this.q<{ e: string | null }>('SELECT SUM(x.`e`) AS e FROM (' + slotsSql + ') x', [c.org, c.org, c.siteId, sqlDateTime(start), cut]),
      this.q<{ g: string | null }>('SELECT SUM(`irradiance_wm2`) AS g FROM `site_weather_samples` WHERE `organization_id` = ? AND `site_id` = ? AND `recorded_at` >= ? AND `recorded_at` <= ? AND `irradiance_wm2` > 0', [c.org, c.siteId, sqlDateTime(start), cut]),
    ]);
    const energy = n(tot[0]?.e);
    const irradiation = (n(irr[0]?.g) * SLOT_HOURS) / 1000;
    const pr = performanceRatioPercent(energy, c.cap, irradiation);
    // previous day over the SAME elapsed time, so "today so far" is not compared with a whole day
    const prevStart = new Date(start.getTime() - 86_400_000);
    const prevCutAt = new Date(prevStart.getTime() + (Math.min(cutoff.getTime(), end.getTime() - 1000) - start.getTime()));
    const prevCut = sqlDateTime(prevCutAt);
    const [prevE, prevW] = await Promise.all([
      this.q<{ e: string | null }>('SELECT SUM(x.`e`) AS e FROM (' + slotsSql + ') x', [c.org, c.org, c.siteId, sqlDateTime(prevStart), prevCut]),
      this.q<{ g: string | null }>('SELECT SUM(`irradiance_wm2`) AS g FROM `site_weather_samples` WHERE `organization_id` = ? AND `site_id` = ? AND `recorded_at` >= ? AND `recorded_at` <= ? AND `irradiance_wm2` > 0', [c.org, c.siteId, sqlDateTime(prevStart), prevCut]),
    ]);
    const prevEnergy = n(prevE[0]?.e);
    const prevPr = performanceRatioPercent(prevEnergy, c.cap, (n(prevW[0]?.g) * SLOT_HOURS) / 1000);
    const live = p.key === c.today && points.length ? points[points.length - 1] : null;
    const prevSlot = (await this.q<{ p: string }>(INVERTER_SLOTS_SQL, [c.org, c.org, c.siteId, sqlDateTime(new Date(prevCutAt.getTime() - 3_600_000)), prevCut])).pop();
    return {
      prev: { energyKwh: prevEnergy, prPercent: prevPr, powerKw: prevSlot ? round(n(prevSlot.p), 2) : null },
      points,
      kpis: {
        currentPowerKw: live ? live.powerKw : null,
        peakPowerKw: points.length ? Math.max(...points.map((x) => x.powerKw ?? 0)) : null,
        energyKwh: round(energy, 2),
        energyChangePercent: roundOrNull(changePercent(energy, prevEnergy), 1),
        prPercent: roundOrNull(pr, 1),
        prChangePoints: prDeltaPoints(pr, prevPr),
      } as Omit<MonitoringKpis, 'inverterTempC' | 'inverterTempMaxC'>,
    };
  }

  private async aggregateParts(c: Ctx, p: Period) {
    const sql = p.range === 'month'
      ? "SELECT DATE_FORMAT(`day`, '%Y-%m-%d') AS k, `energy_kwh` AS e, `peak_power_kw` AS pk, `irradiation_kwh_m2` AS h FROM `telemetry_daily` WHERE `organization_id` = ? AND `site_id` = ? AND `day` BETWEEN ? AND ? ORDER BY `day`"
      : "SELECT DATE_FORMAT(`day`, '%Y-%m') AS k, SUM(`energy_kwh`) AS e, MAX(`peak_power_kw`) AS pk, SUM(`irradiation_kwh_m2`) AS h FROM `telemetry_daily` WHERE `organization_id` = ? AND `site_id` = ? AND `day` BETWEEN ? AND ? GROUP BY k ORDER BY k";
    const rows = await this.q<{ k: string; e: string; pk: string; h: string }>(sql, [c.org, c.siteId, p.from, p.to]);
    const points: MonitoringPoint[] = rows.map((r) => {
      const at = localDayStart(p.range === 'month' ? r.k : `${r.k}-01`);
      return {
        at: at.toISOString(), label: p.range === 'month' ? `${r.k.slice(8, 10)}/${r.k.slice(5, 7)}` : `${r.k.slice(5, 7)}/${r.k.slice(0, 4)}`,
        powerKw: round(n(r.pk), 2), energyKwh: round(n(r.e), 2), irradianceWm2: null, prPercent: roundOrNull(performanceRatioPercent(n(r.e), c.cap, n(r.h)), 1),
      };
    });
    const totals = (await this.q<{ e: string | null; h: string | null }>('SELECT SUM(`energy_kwh`) AS e, SUM(`irradiation_kwh_m2`) AS h FROM `telemetry_daily` WHERE `organization_id` = ? AND `site_id` = ? AND `day` BETWEEN ? AND ?', [c.org, c.siteId, p.from, p.to]))[0];
    const energy = n(totals?.e);
    const irradiation = n(totals?.h);
    const pr = performanceRatioPercent(energy, c.cap, irradiation);
    const elapsed = Math.min(daysBetween(p.from, p.to), daysBetween(p.from, c.today)) + 1;
    const prev = previousWindow(p, elapsed);
    let prevEnergy = 0;
    let prevPr: number | null = null;
    if (prev) {
      const r = (await this.q<{ e: string | null; h: string | null }>('SELECT SUM(`energy_kwh`) AS e, SUM(`irradiation_kwh_m2`) AS h FROM `telemetry_daily` WHERE `organization_id` = ? AND `site_id` = ? AND `day` BETWEEN ? AND ?', [c.org, c.siteId, prev.from, prev.to]))[0];
      prevEnergy = n(r?.e);
      prevPr = performanceRatioPercent(prevEnergy, c.cap, n(r?.h));
    }
    const lt = (await this.q<{ t: Date }>('SELECT `recorded_at` AS t FROM `telemetry_samples` WHERE `organization_id` = ? AND `site_id` = ? AND `recorded_at` <= ? ORDER BY `recorded_at` DESC LIMIT 1', [c.org, c.siteId, sqlDateTime(c.now)]))[0]?.t; // index (site_id, recorded_at): one row
    const live = lt ? (await this.q<{ p: string }>(INVERTER_SLOTS_SQL, [c.org, c.org, c.siteId, sqlDateTime(new Date(lt)), sqlDateTime(new Date(lt))]))[0] : undefined;
    return {
      points,
      kpis: {
        currentPowerKw: live ? round(n(live.p), 2) : null,
        peakPowerKw: points.length ? Math.max(...points.map((x) => x.powerKw ?? 0)) : null,
        energyKwh: round(energy, 2),
        energyChangePercent: roundOrNull(changePercent(energy, prevEnergy), 1),
        prPercent: roundOrNull(pr, 1),
        prChangePoints: prDeltaPoints(pr, prevPr),
      } as Omit<MonitoringKpis, 'inverterTempC' | 'inverterTempMaxC'>,
    };
  }

  private async weatherAt(c: Ctx, at: Date): Promise<MonitoringWeather | null> {
    const r = (await this.q<{ t: Date; irr: string; tmp: string; hum: string; wind: string; cloud: string }>(
      'SELECT `recorded_at` AS t, `irradiance_wm2` AS irr, `ambient_temp_c` AS tmp, `humidity_pct` AS hum, `wind_ms` AS wind, `cloud_pct` AS cloud FROM `site_weather_samples` WHERE `organization_id` = ? AND `site_id` = ? AND `recorded_at` <= ? ORDER BY `recorded_at` DESC LIMIT 1',
      [c.org, c.siteId, sqlDateTime(at)],
    ))[0];
    if (!r) return null;
    return { condition: conditionOf(n(r.cloud)), temperatureC: round(n(r.tmp), 1), humidityPercent: round(n(r.hum), 0), windMs: round(n(r.wind), 1), irradianceWm2: round(n(r.irr), 0), cloudPercent: round(n(r.cloud), 0), windDirection: windDirectionAt(c.siteId, new Date(r.t)), at: new Date(r.t).toISOString(), simulated: true };
  }

  /**
   * Inverter table: latest sample at/before `at` per inverter (offline devices show no live values), plus the energy
   * each inverter produced inside the period (from stored samples: a month/year only covers the retained 30 days).
   */
  private async invertersAt(c: Ctx, p: Period, at: Date | null): Promise<MonitoringInverter[]> {
    const devs = await this.q<{ id: string; serial: string; model: string | null; vendor: ConnectorVendor; status: 'online' | 'offline' | 'warning' }>(
      "SELECT `id`, `serial`, `model`, `vendor`, `status` FROM `devices` WHERE `organization_id` = ? AND `site_id` = ? AND `type` = 'inverter' AND `deleted_at` IS NULL ORDER BY `id`", [c.org, c.siteId]);
    if (!devs.length) return [];
    const ids = devs.map((d) => d.id);
    // ONE bounded query: latest sample of each inverter within the 24 h before `at` (no scan of the 30-day history)
    const latest = at ? await this.q<{ device_id: string; p: string; v: string | null; a: string | null; t: string | null }>(
      'SELECT d.`id` AS device_id, l.p, l.v, l.a, l.t FROM `devices` d JOIN LATERAL (SELECT s.`power_kw` AS p, s.`voltage_v` AS v, s.`current_a` AS a, s.`temperature_c` AS t FROM `telemetry_samples` s WHERE s.`device_id` = d.`id` AND s.`recorded_at` <= ? AND s.`recorded_at` > ? ORDER BY s.`recorded_at` DESC LIMIT 1) l WHERE d.`organization_id` = ? AND d.`site_id` = ? AND d.`id` IN (?)',
      [sqlDateTime(at), sqlDateTime(new Date(at.getTime() - 86_400_000)), c.org, c.siteId, ids]) : [];
    // per-inverter period energy comes from the persisted daily aggregates (any age); no rows = unknown (null), never a false 0
    const energy = await this.q<{ device_id: string; e: string }>(
      'SELECT `device_id`, SUM(`energy_kwh`) AS e FROM `telemetry_device_daily` WHERE `organization_id` = ? AND `site_id` = ? AND `device_id` IN (?) AND `day` BETWEEN ? AND ? GROUP BY `device_id`',
      [c.org, c.siteId, ids, p.from, p.to]);
    const lm = new Map(latest.map((l) => [String(l.device_id), l]));
    const em = new Map(energy.map((e) => [String(e.device_id), n(e.e)]));
    return devs.map((d, i) => {
      const l = d.status === 'offline' ? undefined : lm.get(String(d.id));
      return {
        deviceId: String(d.id), code: /INV-\d+$/i.exec(d.serial)?.[0].toUpperCase() ?? `INV-${String(i + 1).padStart(2, '0')}`, serial: d.serial, model: d.model, vendor: d.vendor, status: d.status,
        voltageV: l ? nn(l.v) : null, currentA: l ? nn(l.a) : null, temperatureC: l ? nn(l.t) : null, powerKw: l ? round(n(l.p), 2) : null, energyKwh: em.has(String(d.id)) ? round(em.get(String(d.id)) as number, 2) : null,
      };
    });
  }

  /** Derived (not detected, no alerts: D5) timeline of one local day: generation start, hot inverters, offline devices, steady state. */
  private async events(c: Ctx, day: string, inverters: MonitoringInverter[], limit = 8): Promise<MonitoringEvent[]> {
    const start = localDayStart(day);
    const end = new Date(Math.min(start.getTime() + 86_400_000, c.now.getTime() + 1000)); // capped at org now
    const out: MonitoringEvent[] = [];
    const first = (await this.q<{ t: Date; p: string }>(
      `SELECT x.t, x.p FROM (SELECT s.\`recorded_at\` AS t, SUM(s.\`power_kw\`) AS p FROM \`telemetry_samples\` s JOIN \`devices\` d ON d.\`id\` = s.\`device_id\` AND d.\`organization_id\` = ? AND d.\`type\` = 'inverter' AND d.\`deleted_at\` IS NULL WHERE s.\`organization_id\` = ? AND s.\`site_id\` = ? AND s.\`recorded_at\` >= ? AND s.\`recorded_at\` < ? GROUP BY s.\`recorded_at\`) x WHERE x.p > 0 ORDER BY x.t LIMIT 1`,
      [c.org, c.org, c.siteId, sqlDateTime(start), sqlDateTime(end)]))[0];
    if (first) out.push({ at: new Date(first.t).toISOString(), type: 'generation_start', severity: 'success', title: 'Bắt đầu phát điện', detail: `Hệ thống bắt đầu phát điện lúc ${localHHmm(new Date(first.t))}, công suất ${round(n(first.p), 1)} kW.` });
    const hot = await this.q<{ id: string; serial: string; t: Date; m: string }>(
      "SELECT d.`id`, d.`serial`, MIN(CASE WHEN s.`temperature_c` >= ? THEN s.`recorded_at` END) AS t, MAX(s.`temperature_c`) AS m FROM `telemetry_samples` s JOIN `devices` d ON d.`id` = s.`device_id` AND d.`organization_id` = ? AND d.`type` = 'inverter' AND d.`deleted_at` IS NULL WHERE s.`organization_id` = ? AND s.`site_id` = ? AND s.`recorded_at` >= ? AND s.`recorded_at` < ? GROUP BY d.`id`, d.`serial` HAVING t IS NOT NULL",
      [TEMP_HIGH_C, c.org, c.org, c.siteId, sqlDateTime(start), sqlDateTime(end)]);
    for (const h of hot) {
      const code = inverters.find((i) => i.deviceId === String(h.id))?.code ?? /INV-\d+$/i.exec(h.serial)?.[0].toUpperCase() ?? h.serial; // the inverter's display code, never the vendor serial
      out.push({ at: new Date(h.t).toISOString(), type: 'temperature_high', severity: 'warning', title: 'Nhiệt độ inverter cao', detail: `${code}: ${round(n(h.m), 0)} °C (ngưỡng theo dõi ${TEMP_HIGH_C} °C).` });
    }
    for (const i of inverters) {
      if (i.status === 'offline') out.push({ at: new Date(c.now).toISOString(), type: 'device_offline', severity: 'warning', title: 'Mất kết nối thiết bị', detail: `${i.code} đang mất kết nối.` });
    }
    if (!hot.length && !inverters.some((i) => i.status === 'offline') && first) {
      out.push({ at: new Date(Math.min(c.now.getTime(), end.getTime() - 1000)).toISOString(), type: 'stable', severity: 'success', title: 'Hệ thống hoạt động ổn định', detail: 'Các inverter vận hành trong ngưỡng bình thường.' });
    }
    return out.sort((a, b) => b.at.localeCompare(a.at)).slice(0, limit);
  }

  // ---------------------------------------------------------------- F7: day summary, events, devices

  /** Selected-day summary (design 06) with the previous-day comparison; authored figures only on the org-now day of a demo org. */
  async daySummary(u: AuthUser, siteId: string, q: { date?: string; from?: string; to?: string }): Promise<SiteDaySummaryDto> {
    const site = await this.monitoredSite(u, siteId);
    const now = await this.nowFor(u.organizationId, site);
    const today = localDateOf(now);
    const day = resolveDayWindow(q, today, 1).firstDay;
    const org = u.organizationId;
    const cap = Number(site.capacityKwp);
    const ctx = { org, siteId: site.id, cap, now, today };
    const period: Period = { range: 'day', key: day, from: day, to: day };
    if (site.telemetrySource === 'vendor') return this.vendor!.summary(org, site, day);
    const [parts, ref] = [await this.dayParts(ctx, period), this.referenceTime(period, today, now)];
    const [weather, inverters] = await Promise.all([ref ? this.weatherAt(ctx, ref) : null, this.invertersAt(ctx, period, ref)]);
    const temps = inverters.map((i) => i.temperatureC).filter((t): t is number => t !== null);
    const [aCap, aKpi, aCurve, aWx] = await Promise.all([
      this.authored(org, site.id, day, 'site.header.capacityKwp', parseCapacity),
      this.authored(org, site.id, day, 'kpi.today', parseToday),
      this.authored(org, site.id, day, 'curve.day', parseCurve),
      this.authored(org, site.id, day, 'weather', parseWeather),
    ]);
    const k = parts.kpis;
    const kw = (mw: number) => round(mw * 1000, 3);
    const power = aKpi
      ? { value: kw(aKpi.powerMwp), previous: round(kw(aKpi.powerMwp) - kw(aKpi.powerDeltaMwp), 3), delta: kw(aKpi.powerDeltaMwp), deltaPct: aKpi.powerDeltaPct, authored: true }
      : { value: k.currentPowerKw, previous: parts.prev.powerKw, delta: k.currentPowerKw !== null && parts.prev.powerKw !== null ? round(k.currentPowerKw - parts.prev.powerKw, 2) : null,
        deltaPct: k.currentPowerKw !== null && parts.prev.powerKw !== null ? roundOrNull(changePercent(k.currentPowerKw, parts.prev.powerKw), 1) : null, authored: false };
    const energy = aKpi
      ? { value: kw(aKpi.energyMwh), previous: round(kw(aKpi.energyMwh) / (1 + aKpi.energyDeltaPct / 100), 0), delta: round(kw(aKpi.energyMwh) - kw(aKpi.energyMwh) / (1 + aKpi.energyDeltaPct / 100), 0), deltaPct: aKpi.energyDeltaPct, authored: true, deltaLabel: aKpi.energyDeltaLabel }
      : { value: k.energyKwh, previous: round(parts.prev.energyKwh, 2), delta: round((k.energyKwh ?? 0) - parts.prev.energyKwh, 2), deltaPct: k.energyChangePercent, authored: false, deltaLabel: 'so với hôm qua' };
    const domainCurve: DayCurvePoint[] = parts.points.map((p) => ({ at: p.at, label: p.label, powerKw: p.powerKw ?? 0, prPercent: p.prPercent }));
    const curve = aCurve
      ? {
        authored: true, compareDate: aCurve.compareDate, totalKwh: kw(aCurve.totalMwh), deltaPct: aCurve.deltaPct,
        points: aCurve.hours.map((h, i): DayCurvePoint => ({ at: new Date(localDayStart(day).getTime() + (Number(h.slice(0, 2)) * 60 + Number(h.slice(3, 5))) * 60_000).toISOString(), label: h, powerKw: kw(aCurve.values[i] ?? 0), prPercent: aCurve.tooltip?.hour === h ? aCurve.tooltip.prPct : null })),
      }
      : { authored: false, compareDate: addDays(day, -1), totalKwh: k.energyKwh, deltaPct: k.energyChangePercent, points: domainCurve };
    const wx: SiteDayWeatherDto | null = aWx
      ? { condition: aWx.condition, temperatureC: aWx.tempC, humidityPercent: aWx.humidityPct, windMs: aWx.windMs, windDirection: aWx.windDir, irradianceWm2: aWx.irradianceWm2, cloudPercent: null, at: now.toISOString(), simulated: true, authored: true }
      : weather ? { ...weather, authored: false } : null;
    return {
      simulated: true, timezone: 'UTC+7', date: day, previousDate: addDays(day, -1), today,
      from: localDayStart(day).toISOString(), to: localDayStart(addDays(day, 1)).toISOString(),
      site: { id: site.id, name: site.name, slug: site.slug, province: site.province, connectorVendor: site.connectorVendor, status: site.status },
      capacityKwp: aCap ? { value: aCap.capacityKwp, authored: true } : { value: cap, authored: false },
      power, energy,
      pr: { percent: k.prPercent, previousPercent: roundOrNull(parts.prev.prPercent, 1), deltaPoints: k.prChangePoints, authored: false },
      inverterTemp: { meanC: temps.length ? round(temps.reduce((a, b) => a + b, 0) / temps.length, 1) : null, maxC: temps.length ? round(Math.max(...temps), 1) : null, authored: false },
      curve, weather: wx, hasData: parts.points.length > 0 || curve.authored,
    };
  }

  /**
   * Site events, newest first, paged. Window = `date` | `from`/`to` (VN midnights, at most 31 days, capped at org now), default the org-now day.
   * Derived from telemetry (D5 has no event log). For a demo org whose window is exactly the org-now day, the authored S10 events REPLACE the derived ones.
   */
  async eventsList(u: AuthUser, siteId: string, q: PageQuery & { date?: string; from?: string; to?: string }): Promise<ListResponse<SiteEventDto, SiteEventsSummary>> {
    const site = await this.monitoredSite(u, siteId);
    const now = await this.nowFor(u.organizationId, site);
    const today = localDateOf(now);
    const w = resolveDayWindow(q, today, 31);
    const { page, pageSize } = resolvePage(q);
    const org = u.organizationId;
    const ctx = { org, siteId: site.id, cap: Number(site.capacityKwp), now, today };
    if (site.telemetrySource === 'vendor') return envelope([], 0, page, pageSize, { from: w.from.toISOString(), to: w.to.toISOString(), authored: false, simulated: false });
    const summary: SiteEventsSummary = { from: w.from.toISOString(), to: w.to.toISOString(), authored: false, simulated: true };
    let all: SiteEventDto[] = [];
    const authored = w.days === 1
      ? await this.authored(org, site.id, w.firstDay, 'events.recent', parseEvents) : null;
    if (authored) {
      summary.authored = true;
      const sev: Record<string, MonitoringEventSeverity> = { ok: 'ok', warn: 'warning', warning: 'warning', info: 'info', crit: 'critical', critical: 'critical' };
      const type: Record<string, SiteEventType> = { 'Bắt đầu phát điện': 'generation_start', 'Nhiệt độ inverter cao': 'temperature_high', 'Mất kết nối thiết bị': 'device_offline', 'Kết nối lại thiết bị': 'device_reconnected', 'Hệ thống hoạt động ổn định': 'stable' };
      all = authored.filter((e) => new Date(e.at) <= now).map((e) => ({ at: new Date(e.at).toISOString(), type: type[e.title] ?? 'other', severity: sev[e.tone] ?? 'info', title: e.title, detail: e.text, authored: true }));
    } else {
      for (let d = w.firstDay; d <= w.lastDay && d <= today; d = addDays(d, 1)) {
        const inv = d === today ? await this.invertersAt(ctx, { range: 'day', key: d, from: d, to: d }, now) : [];
        const sevOf = (s: MonitoringEvent['severity']): MonitoringEventSeverity => (s === 'success' ? 'ok' : s);
        for (const e of await this.events(ctx, d, inv, Number.POSITIVE_INFINITY)) all.push({ at: e.at, type: e.type, severity: sevOf(e.severity), title: e.title, detail: e.detail, authored: false });
      }
    }
    all.sort((a, b) => b.at.localeCompare(a.at) || a.title.localeCompare(b.title) || a.detail.localeCompare(b.detail)); // total order: stable pages
    return envelope(all.slice((page - 1) * pageSize, page * pageSize), all.length, page, pageSize, summary);
  }

  /** Inverters of the site (paged, by serial) with the latest sample at or before org now; offline devices show no live values. */
  async devices(u: AuthUser, siteId: string, q: PageQuery): Promise<ListResponse<SiteDeviceDto>> {
    const site = await this.monitoredSite(u, siteId);
    const now = await this.nowFor(u.organizationId, site);
    if (site.telemetrySource === 'vendor') return this.vendor!.devices(u.organizationId, siteId, q);
    const { page, pageSize } = resolvePage(q);
    const org = u.organizationId;
    const where = "`organization_id` = ? AND `site_id` = ? AND `type` = 'inverter' AND `deleted_at` IS NULL";
    const total = n((await this.q<{ c: string }>(`SELECT COUNT(*) AS c FROM \`devices\` WHERE ${where}`, [org, site.id]))[0]?.c);
    const rows = await this.q<{ id: string; serial: string; model: string | null; vendor: ConnectorVendor; status: 'online' | 'offline' | 'warning'; v: string | null; a: string | null; t: string | null; p: string | null; at: Date | null }>(
      `SELECT d.\`id\`, d.\`serial\`, d.\`model\`, d.\`vendor\`, d.\`status\`, l.v, l.a, l.t, l.p, l.at FROM \`devices\` d LEFT JOIN LATERAL (SELECT s.\`voltage_v\` AS v, s.\`current_a\` AS a, s.\`temperature_c\` AS t, s.\`power_kw\` AS p, s.\`recorded_at\` AS at FROM \`telemetry_samples\` s WHERE s.\`device_id\` = d.\`id\` AND s.\`recorded_at\` <= ? ORDER BY s.\`recorded_at\` DESC LIMIT 1) l ON TRUE WHERE d.\`organization_id\` = ? AND d.\`site_id\` = ? AND d.\`type\` = 'inverter' AND d.\`deleted_at\` IS NULL ORDER BY d.\`serial\`, d.\`id\` LIMIT ? OFFSET ?`,
      [sqlDateTime(now), org, site.id, pageSize, (page - 1) * pageSize]);
    const health: Record<string, DeviceHealth> = { online: 'healthy', warning: 'minor_warning', offline: 'offline' };
    const items = rows.map((d, i): SiteDeviceDto => {
      const code = /INV-(\d+)$/i.exec(d.serial);
      const c = code ? `INV-${code[1]}` : `INV-${String((page - 1) * pageSize + i + 1).padStart(2, '0')}`;
      const live = d.status !== 'offline' && d.at !== null;
      return {
        id: String(d.id), code: c.toUpperCase(), label: `${c.toUpperCase()} (String ${Number(c.slice(4))})`, serial: d.serial, model: d.model, vendor: d.vendor, health: health[d.status] ?? 'healthy',
        voltageV: live ? nn(d.v) : null, currentA: live ? nn(d.a) : null, temperatureC: live ? nn(d.t) : null, powerKw: live && d.p !== null ? round(n(d.p), 2) : null, sampleAt: live ? new Date(d.at as Date).toISOString() : null,
      };
    });
    return envelope(items, total, page, pageSize);
  }
}

/** Range key of a single-VN-day window in `demo_screen_summaries.range_key` (varchar(16); the fixture spec names 2025-01-20..2025-01-20 "D20"). */
export const dayRangeKey = (day: string): string => `D${day.slice(8, 10)}`;

interface Ctx { org: string; siteId: string; cap: number; now: Date; today: string }
const roundOrNull = (v: number | null, p: number): number | null => (v === null ? null : round(v, p));

/**
 * PR change in points, from the SAME 1-decimal values the summary shows (percent / previousPercent): the figure on screen is always
 * `percent - previousPercent`, never a delta of the unrounded ratios (those can round to 78,4 - 77,1 = +1,4 while showing 1,3).
 */
export function prDeltaPoints(pr: number | null, prevPr: number | null): number | null {
  return pr !== null && prevPr !== null ? round(round(pr, 1) - round(prevPr, 1), 1) : null;
}

/** Site power/energy per slot, INVERTERS ONLY (meters read the same energy again; dataloggers have no samples). Params: org, org, site, from, to. */
const INVERTER_SLOTS_SQL = "SELECT s.`recorded_at` AS t, SUM(s.`power_kw`) AS p, SUM(s.`energy_interval_kwh`) AS e FROM `telemetry_samples` s JOIN `devices` d ON d.`id` = s.`device_id` AND d.`organization_id` = ? AND d.`type` = 'inverter' AND d.`deleted_at` IS NULL WHERE s.`organization_id` = ? AND s.`site_id` = ? AND s.`recorded_at` >= ? AND s.`recorded_at` <= ? GROUP BY s.`recorded_at` ORDER BY s.`recorded_at`";
