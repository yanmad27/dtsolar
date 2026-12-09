import type { EntityManager } from 'typeorm';
import type { SimulationProfile } from '@dt/shared';
import { Device } from '../../database/entities/device.entity';
import { SiteSimulation } from '../../database/entities/site-simulation.entity';
import { Site } from '../../database/entities/site.entity';
import { createSimulator, DEFAULT_DROP_PERCENT, SIM_EPOCH, type SimSite } from './sim-model';
import { addDays, localDateOf, slotsOfDay, SLOTS_PER_DAY, sqlDateTime } from './time';

/** Raw samples are kept for the last 30 local days, daily aggregates for the last 365 (and never before SIM_EPOCH). */
export const SAMPLE_DAYS = 30;
export const DAILY_DAYS = 365;
const BATCH = 1000;

export interface SimulationInit { profile?: SimulationProfile; anchorDate?: string | null; dropPercent?: number }
export interface GenerateOptions {
  /** Injected clock (tests). */
  now?: Date;
  /** Only (re)generate local dates >= this (aggregates and samples); default = the whole retention window. */
  fromDate?: string;
}
export interface GenerateResult {
  siteId: string; from: string; to: string; samples: number; weather: number; daily: number;
  profile: SimulationProfile; anchorDate: string | null; dropPercent: number;
}

/** The site's scenario row; created on first use (default `output_drop`, anchored on today, UTC+7) and race-safe. */
export async function ensureSimulation(m: EntityManager, organizationId: string, siteId: string, now: Date, init: SimulationInit = {}): Promise<SiteSimulation> {
  const repo = m.getRepository(SiteSimulation);
  const found = await repo.findOne({ where: { organizationId, siteId } });
  if (found) return found;
  const profile = init.profile ?? 'output_drop';
  await m.query(
    'INSERT IGNORE INTO `site_simulations` (`organization_id`, `site_id`, `profile`, `anchor_date`, `drop_percent`) VALUES (?, ?, ?, ?, ?)',
    [organizationId, siteId, profile, profile === 'normal' ? null : (init.anchorDate ?? localDateOf(now)), init.dropPercent ?? DEFAULT_DROP_PERCENT],
  );
  return repo.findOneOrFail({ where: { organizationId, siteId } });
}

/** Rows a regeneration from `fromDate` writes for `deviceCount` sample-producing devices (sync/async decision). */
export function estimateSampleRows(deviceCount: number, fromDate: string, now: Date): number {
  const today = localDateOf(now);
  const first = fromDate > addDays(today, -(SAMPLE_DAYS - 1)) ? fromDate : addDays(today, -(SAMPLE_DAYS - 1));
  const days = Math.max(0, (Date.parse(`${today}T00:00:00Z`) - Date.parse(`${first}T00:00:00Z`)) / 86_400_000 + 1);
  return Math.round(days * SLOTS_PER_DAY * Math.max(1, deviceCount));
}

async function flush(m: EntityManager, sql: string, width: number, rows: unknown[][]): Promise<void> {
  for (let i = 0; i < rows.length; i += BATCH) {
    const chunk = rows.slice(i, i + BATCH);
    await m.query(sql.replace('%VALUES%', chunk.map(() => `(${new Array(width).fill('?').join(',')})`).join(',')), chunk.flat());
  }
}

const SAMPLE_SQL = 'INSERT INTO `telemetry_samples` (`organization_id`,`site_id`,`device_id`,`recorded_at`,`power_kw`,`energy_interval_kwh`,`energy_total_kwh`,`voltage_v`,`current_a`,`temperature_c`) VALUES %VALUES% AS n ON DUPLICATE KEY UPDATE `power_kw`=n.`power_kw`,`energy_interval_kwh`=n.`energy_interval_kwh`,`energy_total_kwh`=n.`energy_total_kwh`,`voltage_v`=n.`voltage_v`,`current_a`=n.`current_a`,`temperature_c`=n.`temperature_c`';
const WEATHER_SQL = 'INSERT INTO `site_weather_samples` (`organization_id`,`site_id`,`recorded_at`,`irradiance_wm2`,`ambient_temp_c`,`humidity_pct`,`wind_ms`,`cloud_pct`) VALUES %VALUES% AS n ON DUPLICATE KEY UPDATE `irradiance_wm2`=n.`irradiance_wm2`,`ambient_temp_c`=n.`ambient_temp_c`,`humidity_pct`=n.`humidity_pct`,`wind_ms`=n.`wind_ms`,`cloud_pct`=n.`cloud_pct`';
const DAILY_SQL = 'INSERT INTO `telemetry_daily` (`organization_id`,`site_id`,`day`,`energy_kwh`,`peak_power_kw`,`irradiation_kwh_m2`) VALUES %VALUES% AS n ON DUPLICATE KEY UPDATE `energy_kwh`=n.`energy_kwh`,`peak_power_kw`=n.`peak_power_kw`,`irradiation_kwh_m2`=n.`irradiation_kwh_m2`';

/**
 * Generates (upserts) the simulated telemetry of ONE site. `organizationId` is a parameter supplied by trusted code
 * (verified JWT user, the core queue payload or the seed context) and is applied to every read AND write: a site that
 * does not belong to it yields `null`. Idempotent: the unique keys (device_id, recorded_at), (site_id, recorded_at)
 * and (site_id, day) turn a rerun into updates of identical values (row counts never change).
 * The caller owns the transaction. Today is generated only up to `now`; future slots are never stored.
 */
export async function generateSite(m: EntityManager, organizationId: string, siteId: string, opts: GenerateOptions = {}, init: SimulationInit = {}): Promise<GenerateResult | null> {
  const now = opts.now ?? new Date();
  const site = await m.findOne(Site, { where: { id: siteId, organizationId } });
  if (!site) return null;
  const devices = await m.find(Device, { where: { siteId, organizationId }, order: { id: 'ASC' } });
  const sim = await ensureSimulation(m, organizationId, siteId, now, init);
  const simSite: SimSite = {
    id: site.id, capacityKwp: Number(site.capacityKwp), profile: sim.profile, dropPercent: Number(sim.dropPercent), anchorDate: sim.profile === 'normal' ? null : sim.anchorDate,
    devices: [...devices].sort((a, b) => (BigInt(a.id) < BigInt(b.id) ? -1 : 1)).map((d) => ({ id: d.id, type: d.type, ratedKw: d.ratedKw === null ? null : Number(d.ratedKw) })),
  };
  const simulator = createSimulator(simSite);
  const today = localDateOf(now);
  const clamp = (d: string) => (opts.fromDate && opts.fromDate > d ? opts.fromDate : d);
  const dailyFrom = clamp(addDays(today, -(DAILY_DAYS - 1)) > SIM_EPOCH ? addDays(today, -(DAILY_DAYS - 1)) : SIM_EPOCH);
  const sampleFrom = clamp(addDays(today, -(SAMPLE_DAYS - 1)));
  const samples: unknown[][] = [];
  const weather: unknown[][] = [];
  const daily: unknown[][] = [];
  const producing = simulator.inverters.length > 0;
  for (let date = dailyFrom; date <= today; date = addDays(date, 1)) {
    const slots = slotsOfDay(date);
    const upTo = date === today ? slots.filter((t) => t.getTime() <= now.getTime()).length : slots.length;
    if (upTo === 0) continue;
    if (producing) {
      const agg = simulator.siteDay(date, upTo);
      daily.push([organizationId, siteId, date, agg.energyKwh, agg.peakPowerKw, agg.irradiationKwhM2]);
    }
    if (date < sampleFrom) continue;
    simulator.weatherDay(date, upTo).forEach((w, s) => weather.push([organizationId, siteId, sqlDateTime(slots[s]), w.irradianceWm2, w.ambientTempC, w.humidityPct, w.windMs, w.cloudPct]));
    for (const dev of simSite.devices) {
      simulator.deviceDay(dev, date, upTo).forEach((p, s) => samples.push([organizationId, siteId, dev.id, sqlDateTime(slots[s]), p.powerKw, p.energyIntervalKwh, p.energyTotalKwh, p.voltageV, p.currentA, p.temperatureC]));
    }
  }
  await flush(m, SAMPLE_SQL, 10, samples);
  await flush(m, WEATHER_SQL, 8, weather);
  await flush(m, DAILY_SQL, 6, daily);
  return { siteId, from: sampleFrom < dailyFrom ? sampleFrom : dailyFrom, to: today, samples: samples.length, weather: weather.length, daily: daily.length, profile: sim.profile, anchorDate: simSite.anchorDate, dropPercent: simSite.dropPercent };
}
