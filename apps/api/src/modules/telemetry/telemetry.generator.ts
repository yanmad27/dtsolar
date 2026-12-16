import type { DataSource, EntityManager } from 'typeorm';
import type { SimulationProfile } from '@dt/shared';
import { Device } from '../../database/entities/device.entity';
import { SiteSimulation } from '../../database/entities/site-simulation.entity';
import { Site } from '../../database/entities/site.entity';
import { createSimulator, DEFAULT_DROP_PERCENT, SIM_EPOCH, type SimSite } from './sim-model';
import { phs, quoteId } from '../../core/sql';
import { addDays, daysBetween, localDateOf, slotsOfDay, SLOTS_PER_DAY, sqlDateTime } from './time';

/** Raw samples are kept for the last 30 local days, daily aggregates for the last 365 (and never before SIM_EPOCH). */
export const SAMPLE_DAYS = 30;
export const DAILY_DAYS = 365;
const BATCH = 1000;
/** Local days generated per transaction: bounds memory (rows) and the time the site lock is held. */
export const CHUNK_DAYS = 7;

export interface SimulationInit { profile?: SimulationProfile; anchorDate?: string | null; dropPercent?: number }
export interface GenerateOptions {
  /** Fixed clock (tests, the seed). */
  now?: Date;
  /** Clock read PER CHUNK under the site lock (job/endpoint code; may be async, per org); wins over `now`. */
  clock?: (m?: EntityManager) => Date | Promise<Date>;
  /**
   * Regenerate local dates >= this (samples, weather AND aggregates, so counters and daily values stay coherent), clamped
   * to the 365-day / SIM_EPOCH floor. Default: samples for the last 30 days, aggregates for the whole 365 days.
   */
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
    'INSERT INTO site_simulations (organization_id, site_id, profile, anchor_date, drop_percent) VALUES ($1, $2, $3, $4, $5) ON CONFLICT DO NOTHING',
    [organizationId, siteId, profile, profile === 'normal' ? null : (init.anchorDate ?? localDateOf(now)), init.dropPercent ?? DEFAULT_DROP_PERCENT],
  );
  return repo.findOneOrFail({ where: { organizationId, siteId } });
}

/** Floor of the stored history: 365 days, never before SIM_EPOCH. */
export const historyFloor = (today: string): string => (addDays(today, -(DAILY_DAYS - 1)) > SIM_EPOCH ? addDays(today, -(DAILY_DAYS - 1)) : SIM_EPOCH);

/** Sample rows a regeneration from `fromDate` writes for `deviceCount` sample-producing devices (sync/async decision). */
export function estimateSampleRows(deviceCount: number, fromDate: string, now: Date): number {
  const today = localDateOf(now);
  const first = fromDate > historyFloor(today) ? fromDate : historyFloor(today);
  return Math.round(Math.max(0, daysBetween(first, today) + 1) * SLOTS_PER_DAY * Math.max(1, deviceCount));
}

/** Last-wins de-duplication on the conflict key: PostgreSQL rejects a row proposed twice in one `ON CONFLICT DO UPDATE` statement. */
function dedupe(rows: unknown[][], keyIdx: number[]): unknown[][] {
  const byKey = new Map<string, unknown[]>();
  for (const r of rows) byKey.set(keyIdx.map((i) => String(r[i])).join('|'), r);
  return [...byKey.values()];
}

/**
 * Multi-row upsert in BATCH-sized statements (PG allows 65535 parameters per statement; widest table here is 10 columns x 1000 rows).
 * `value` columns are the non-key ones: a row is rewritten only when one of them differs, so regenerating identical values neither rewrites
 * hypertable rows nor bumps `updated_at` (trigger) on the daily tables.
 */
async function flush(m: EntityManager, table: string, cols: string[], conflict: string[], keyIdx: number[], valueCols: string[], rows: unknown[][]): Promise<void> {
  const unique = dedupe(rows, keyIdx);
  const w = cols.length;
  const t = quoteId(table);
  const set = valueCols.map((c) => `${quoteId(c)} = EXCLUDED.${quoteId(c)}`).join(', ');
  const differs = `(${valueCols.map((c) => `${t}.${quoteId(c)}`).join(', ')}) IS DISTINCT FROM (${valueCols.map((c) => `EXCLUDED.${quoteId(c)}`).join(', ')})`;
  for (let i = 0; i < unique.length; i += BATCH) {
    const chunk = unique.slice(i, i + BATCH);
    const values = chunk.map((_, r) => `(${phs(w, r * w + 1)})`).join(',');
    await m.query(`INSERT INTO ${t} (${cols.map(quoteId).join(',')}) VALUES ${values} ON CONFLICT (${conflict.map(quoteId).join(',')}) DO UPDATE SET ${set} WHERE ${differs}`, chunk.flat());
  }
}

const SAMPLE_COLS = ['organization_id', 'site_id', 'device_id', 'recorded_at', 'power_kw', 'energy_interval_kwh', 'energy_total_kwh', 'voltage_v', 'current_a', 'temperature_c'];
const WEATHER_COLS = ['organization_id', 'site_id', 'recorded_at', 'irradiance_wm2', 'ambient_temp_c', 'humidity_pct', 'wind_ms', 'cloud_pct'];
const DEVICE_DAILY_COLS = ['organization_id', 'site_id', 'device_id', 'day', 'energy_kwh'];
const DAILY_COLS = ['organization_id', 'site_id', 'day', 'energy_kwh', 'peak_power_kw', 'irradiation_kwh_m2'];

/** `SELECT … FOR UPDATE` on the site row, org-scoped; null when missing, foreign or soft-deleted. The ONLY lock generation takes (no deadlock order to get wrong). */
async function lockSite(m: EntityManager, organizationId: string, siteId: string): Promise<Site | null> {
  return m.getRepository(Site).createQueryBuilder('p').setLock('pessimistic_write').where("p.id = :id AND p.organization_id = :org AND p.status <> 'ban_nhap' AND p.telemetry_source = 'simulated'", { id: siteId, org: organizationId }).getOne();
}

/**
 * Generates (upserts) the simulated telemetry of ONE site, in per-chunk transactions of CHUNK_DAYS local days.
 * Every chunk first takes the site row lock (`FOR UPDATE`, org-scoped) and only THEN reads the devices and the scenario,
 * so a worker job, the 15-min refresh and a manual simulate serialize per site: a chunk always writes values of the
 * profile that is current when it commits (a newer simulate re-generates everything its change affects afterwards),
 * and a site deleted mid-job gets no rows after the delete (the next chunk sees it gone and stops).
 * `organizationId` is supplied by trusted code (verified JWT user, core queue payload, seed context) and applied to every
 * read and write: a site of another org yields `null`. Idempotent: unique keys (device_id, recorded_at),
 * (site_id, recorded_at), (site_id, day), (device_id, day) turn a rerun into updates of identical values.
 * Today is generated only up to `now`; future slots are never stored.
 */
export async function generateSite(ds: DataSource, organizationId: string, siteId: string, opts: GenerateOptions = {}, init: SimulationInit = {}): Promise<GenerateResult | null> {
  const nowAt = async (m?: EntityManager): Promise<Date> => (opts.clock ? opts.clock(m) : (opts.now ?? new Date()));
  const now0 = await nowAt();
  const today = localDateOf(now0);
  const floor = historyFloor(today);
  const from = opts.fromDate ? (opts.fromDate > floor ? opts.fromDate : floor) : undefined;
  const dailyFrom = from ?? floor;
  const sampleFrom = from ?? addDays(today, -(SAMPLE_DAYS - 1));
  const out: GenerateResult = { siteId, from: sampleFrom < dailyFrom ? sampleFrom : dailyFrom, to: today, samples: 0, weather: 0, daily: 0, profile: 'normal', anchorDate: null, dropPercent: DEFAULT_DROP_PERCENT };
  let signature = '';
  let simulator: ReturnType<typeof createSimulator> | null = null;
  let simSite: SimSite | null = null;
  let first = true;
  let revision: number | null = null;
  const lastChunk = (c: string) => addDays(c, CHUNK_DAYS) > today;
  for (let chunkStart = dailyFrom; chunkStart <= today; chunkStart = addDays(chunkStart, CHUNK_DAYS)) {
    const chunkEnd = addDays(chunkStart, CHUNK_DAYS - 1) < today ? addDays(chunkStart, CHUNK_DAYS - 1) : today;
    const done = await ds.transaction(async (m) => {
      const site = await lockSite(m, organizationId, siteId);
      if (!site) return false;
      const devices = await m.find(Device, { where: { siteId, organizationId }, order: { id: 'ASC' } });
      const now = await nowAt(m); // effective cut-off of THIS chunk, read under the lock
      const sim = await ensureSimulation(m, organizationId, siteId, now, init);
      if (revision === null) revision = sim.revision;
      const next: SimSite = {
        id: site.id, capacityKwp: Number(site.capacityKwp), profile: sim.profile, dropPercent: Number(sim.dropPercent), anchorDate: sim.profile === 'normal' ? null : sim.anchorDate,
        devices: [...devices].sort((a, b) => (BigInt(a.id) < BigInt(b.id) ? -1 : 1)).map((d) => ({ id: d.id, type: d.type, ratedKw: d.ratedKw === null ? null : Number(d.ratedKw) })),
      };
      const sig = JSON.stringify(next);
      if (sig !== signature || !simulator) { simulator = createSimulator(next); signature = sig; } // inputs changed between chunks: rebuild (counters depend on them)
      simSite = next;
      const samples: unknown[][] = [];
      const weather: unknown[][] = [];
      const daily: unknown[][] = [];
      const deviceDaily: unknown[][] = [];
      const producing = simulator.inverters.length > 0;
      for (let date = chunkStart; date <= chunkEnd; date = addDays(date, 1)) {
        const slots = slotsOfDay(date);
        let upTo = date === today ? slots.filter((t) => t.getTime() <= now.getTime()).length : slots.length;
        if (date === today) { // never move today's totals backwards: cover at least the slots another run already stored
          const stored = (await m.query('SELECT MAX(recorded_at) AS t FROM telemetry_samples WHERE site_id = $1 AND recorded_at >= $2 AND recorded_at < $3', [siteId, sqlDateTime(slots[0]), sqlDateTime(new Date(slots[0].getTime() + 86_400_000))]))[0]?.t as Date | null;
          if (stored) upTo = Math.max(upTo, slots.filter((t) => t.getTime() <= new Date(stored).getTime()).length);
        }
        if (upTo === 0) continue;
        if (producing) {
          const agg = simulator.siteDay(date, upTo);
          daily.push([organizationId, siteId, date, agg.energyKwh, agg.peakPowerKw, agg.irradiationKwhM2]);
          for (const inv of simulator.inverters) deviceDaily.push([organizationId, siteId, inv.id, date, simulator.deviceEnergy(inv, date, upTo)]);
        }
        if (date < sampleFrom) continue;
        simulator.weatherDay(date, upTo).forEach((w, s) => weather.push([organizationId, siteId, sqlDateTime(slots[s]), w.irradianceWm2, w.ambientTempC, w.humidityPct, w.windMs, w.cloudPct]));
        for (const dev of next.devices) {
          simulator.deviceDay(dev, date, upTo).forEach((p, s) => samples.push([organizationId, siteId, dev.id, sqlDateTime(slots[s]), p.powerKw, p.energyIntervalKwh, p.energyTotalKwh, p.voltageV, p.currentA, p.temperatureC]));
        }
      }
      await flush(m, 'telemetry_samples', SAMPLE_COLS, ['device_id', 'recorded_at'], [2, 3], SAMPLE_COLS.slice(4), samples);
      await flush(m, 'site_weather_samples', WEATHER_COLS, ['site_id', 'recorded_at'], [1, 2], WEATHER_COLS.slice(3), weather);
      await flush(m, 'telemetry_daily', DAILY_COLS, ['site_id', 'day'], [1, 2], DAILY_COLS.slice(3), daily);
      await flush(m, 'telemetry_device_daily', DEVICE_DAILY_COLS, ['device_id', 'day'], [2, 3], DEVICE_DAILY_COLS.slice(4), deviceDaily);
      out.samples += samples.length; out.weather += weather.length; out.daily += daily.length;
      // the run that reaches today clears `pending` when it covered pending_from and no newer re-arm happened meanwhile
      if (lastChunk(chunkStart) && sim.generationStatus === 'pending' && sim.revision === revision && (!sim.pendingFrom || dailyFrom <= (String(sim.pendingFrom).slice(0, 10) > floor ? String(sim.pendingFrom).slice(0, 10) : floor))) {
        await m.update(SiteSimulation, { id: sim.id }, { generationStatus: 'ready', pendingFrom: null });
      }
      return true;
    });
    if (!done) return first ? null : out; // deleted mid-job: stop, nothing more is written
    first = false;
  }
  const last = simSite as SimSite | null;
  if (last) { out.profile = last.profile; out.anchorDate = last.anchorDate; out.dropPercent = last.dropPercent; }
  return out;
}
