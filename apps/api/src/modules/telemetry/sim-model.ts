import type { SimulationProfile } from '@dt/shared';
import { round, type DeviceKind } from './energy';
import { addDays, daysBetween, DAY_FIRST_HOUR, SLOT_HOURS, SLOT_MINUTES, SLOTS_PER_DAY } from './time';

/**
 * Deterministic telemetry simulator (pure: no DB, no clock, no Math.random). Every value is a function of
 * (site id, device id, local date, slot, profile, anchor) so reruns, the seed, the worker and the simulate endpoint all
 * produce identical samples.
 *
 * Scenario `output_drop` (default for new sites): on `anchorDate` and the day before it, ONE inverter (the 2nd
 * inverter, or the only one) produces `dropPercent` % less than the mean of its STORED values for the same slot over
 * the 7 days before that day: P(D, s) = (1 - d) * mean_{j=1..7} P(D - j, s). So at ANY cut-off time of a drop day the
 * day-so-far energy of that inverter is exactly (1 - d) x the trailing-7-day energy for the same hours (both for the
 * latest complete day and for today). The drop inverter also runs +20 degC hotter (evidence for D5).
 */
export const SIM_EPOCH = '2025-01-01';
export const DEFAULT_DROP_PERCENT = 18;
export const SIM_TRAILING_DAYS = 7;
const TEMP_DROP_DELTA_C = 20;

export interface SimDevice { id: string; type: DeviceKind; ratedKw: number | null }
export interface SimSite {
  id: string;
  capacityKwp: number;
  /** All devices of the site, ordered by id ascending (INV order). */
  devices: SimDevice[];
  profile: SimulationProfile;
  dropPercent: number;
  /** Latest drop day (local date); null with profile `normal`. */
  anchorDate: string | null;
}
export interface SimWeather { irradianceWm2: number; ambientTempC: number; humidityPct: number; windMs: number; cloudPct: number }
export interface SimSample { powerKw: number; energyIntervalKwh: number; energyTotalKwh: number; voltageV: number | null; currentA: number | null; temperatureC: number | null }

/** FNV-1a + avalanche, mapped to [0, 1). */
export function hash01(key: string): number {
  let h = 2166136261;
  for (let i = 0; i < key.length; i++) { h ^= key.charCodeAt(i); h = Math.imul(h, 16777619); }
  h ^= h >>> 13; h = Math.imul(h, 0x5bd1e995); h ^= h >>> 15;
  return (h >>> 0) / 4294967296;
}
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
const slotHour = (slot: number) => DAY_FIRST_HOUR + (slot * SLOT_MINUTES) / 60;
/** Clear-sky shape: 0 outside 05:30-18:00 local, sine in between (peak ~11:45). */
const clearSky = (h: number) => (h <= 5.5 || h >= 18 ? 0 : Math.sin((Math.PI * (h - 5.5)) / 12.5) ** 1.15);
const dayOfYear = (d: string) => Math.floor(daysBetween(`${d.slice(0, 4)}-01-01`, d)) + 1;

export function createSimulator(site: SimSite) {
  const inverters = site.devices.filter((d) => d.type === 'inverter');
  const affected = site.profile === 'output_drop' && site.anchorDate && inverters.length ? inverters[Math.min(1, inverters.length - 1)] : null;
  const prSite = 0.8 + 0.07 * hash01(`pr|${site.id}`);
  const dropFactor = 1 - site.dropPercent / 100;
  const weatherMemo = new Map<string, SimWeather[]>();
  const powerMemo = new Map<string, Float64Array>();
  const energyMemo = new Map<string, number>();
  const cumMemo = new Map<string, number[]>();

  const isDropDay = (date: string) => !!affected && !!site.anchorDate && (date === site.anchorDate || date === addDays(site.anchorDate, -1));

  const weatherOfDay = (date: string): SimWeather[] => {
    let w = weatherMemo.get(date);
    if (w) return w;
    // Mild day-to-day variation (0.88..1.0): healthy inverters stay within ~±8 % of their trailing 7-day mean, far from the -18 % scenario.
    const dayF = 0.88 + 0.12 * hash01(`day|${site.id}|${date}`);
    const seas = 1 + 0.1 * Math.cos((2 * Math.PI * (dayOfYear(date) - 105)) / 365);
    const tBase = 24 + 3 * hash01(`temp|${site.id}|${date}`) + 2 * dayF;
    w = Array.from({ length: SLOTS_PER_DAY }, (_, s) => {
      const clear = clearSky(slotHour(s));
      const noise = 1 + (hash01(`g|${site.id}|${date}|${s}`) - 0.5) * 0.06;
      return {
        irradianceWm2: round(Math.max(0, 1000 * clear * dayF * seas * noise), 2),
        ambientTempC: round(tBase + 8 * clear, 2),
        humidityPct: round(clamp(88 - 28 * clear * dayF - 6 * hash01(`h|${site.id}|${date}|${s}`), 25, 100), 2),
        windMs: round(1 + 2.5 * hash01(`w|${site.id}|${date}|${s >> 2}`), 2),
        cloudPct: round(clamp((1 - dayF) * 300 + 6 * hash01(`c|${site.id}|${date}|${s >> 1}`), 0, 100), 2),
      };
    });
    weatherMemo.set(date, w);
    return w;
  };

  const ratedOf = (dev: SimDevice) => (dev.ratedKw && dev.ratedKw > 0 ? dev.ratedKw : site.capacityKwp / Math.max(1, inverters.length));

  /** Stored (3-decimal) inverter output per slot of `date`. */
  const inverterPowers = (dev: SimDevice, date: string): Float64Array => {
    const key = `${dev.id}|${date}`;
    let p = powerMemo.get(key);
    if (p) return p;
    p = new Float64Array(SLOTS_PER_DAY);
    if (affected?.id === dev.id && isDropDay(date)) {
      const prior = Array.from({ length: SIM_TRAILING_DAYS }, (_, j) => inverterPowers(dev, addDays(date, -(j + 1))));
      for (let s = 0; s < SLOTS_PER_DAY; s++) p[s] = round(dropFactor * (prior.reduce((t, a) => t + a[s], 0) / SIM_TRAILING_DAYS), 3);
    } else {
      const rated = ratedOf(dev);
      const bias = (hash01(`bias|${dev.id}`) - 0.5) * 0.02;
      const w = weatherOfDay(date);
      for (let s = 0; s < SLOTS_PER_DAY; s++) {
        const jitter = (hash01(`j|${dev.id}|${date}|${s}`) - 0.5) * 0.04;
        p[s] = round(Math.min(rated, rated * (w[s].irradianceWm2 / 1000) * prSite * (1 + bias + jitter)), 3);
      }
    }
    powerMemo.set(key, p);
    return p;
  };

  const meterPowers = (date: string): Float64Array => {
    const out = new Float64Array(SLOTS_PER_DAY);
    for (const inv of inverters) { const p = inverterPowers(inv, date); for (let s = 0; s < SLOTS_PER_DAY; s++) out[s] += p[s]; }
    for (let s = 0; s < SLOTS_PER_DAY; s++) out[s] = round(out[s] * 0.985, 3);
    return out;
  };
  const powersOf = (dev: SimDevice, date: string): Float64Array | null =>
    dev.type === 'inverter' ? inverterPowers(dev, date) : dev.type === 'meter' ? meterPowers(date) : null;
  const intervalOf = (powerKw: number) => round(powerKw * SLOT_HOURS, 4);
  /** The counter is kept in integer units of 0,0001 kWh (the interval resolution): exact sums, so day boundaries and reruns can never differ by float noise. */
  const unitsOf = (powerKw: number) => Math.round(intervalOf(powerKw) * 10_000);

  const dayEnergy = (dev: SimDevice, date: string): number => {
    const key = `${dev.id}|${date}`;
    let e = energyMemo.get(key);
    if (e === undefined) {
      const p = powersOf(dev, date);
      e = p ? Array.from(p).reduce((t, v) => t + unitsOf(v), 0) : 0; // integer units
      energyMemo.set(key, e);
    }
    return e;
  };

  /** Lifetime counter (integer units of 0,0001 kWh) at the start of local `date` (offset + all interval energy since SIM_EPOCH). */
  const totalAtDayStart = (dev: SimDevice, date: string): number => {
    let cum = cumMemo.get(dev.id);
    if (!cum) { cum = [Math.round((5000 + hash01(`off|${dev.id}`) * 50000) * 10_000)]; cumMemo.set(dev.id, cum); }
    const idx = Math.max(0, daysBetween(SIM_EPOCH, date));
    while (cum.length <= idx) cum.push(cum[cum.length - 1] + dayEnergy(dev, addDays(SIM_EPOCH, cum.length - 1)));
    return cum[idx];
  };

  /** Samples of one device for `date`, slots [0, upToSlot). Dataloggers have none. */
  const deviceDay = (dev: SimDevice, date: string, upToSlot = SLOTS_PER_DAY): SimSample[] => {
    const powers = powersOf(dev, date);
    if (!powers) return [];
    const w = weatherOfDay(date);
    const rated = dev.type === 'inverter' ? ratedOf(dev) : 0;
    const drop = dev.type === 'inverter' && affected?.id === dev.id && isDropDay(date);
    let total = totalAtDayStart(dev, date);
    const out: SimSample[] = [];
    for (let s = 0; s < Math.min(upToSlot, SLOTS_PER_DAY); s++) {
      const power = powers[s];
      const interval = intervalOf(power);
      total += unitsOf(power);
      if (dev.type === 'meter') {
        out.push({ powerKw: power, energyIntervalKwh: interval, energyTotalKwh: round(total / 10_000, 3), voltageV: 400, currentA: round((power * 1000) / (Math.sqrt(3) * 400), 2), temperatureC: null });
      } else {
        const v = round(900 + 200 * clamp(w[s].irradianceWm2 / 1000, 0, 1) + 10 * hash01(`v|${dev.id}|${date}|${s}`), 2);
        const t = w[s].ambientTempC + 22 * (rated > 0 ? power / rated : 0) + 4 * hash01(`t|${dev.id}`) + (drop ? TEMP_DROP_DELTA_C : 0);
        out.push({ powerKw: power, energyIntervalKwh: interval, energyTotalKwh: round(total / 10_000, 3), voltageV: v, currentA: round((power * 1000) / v, 2), temperatureC: round(t, 2) });
      }
    }
    return out;
  };

  return {
    inverters,
    affectedInverterId: affected?.id ?? null,
    isDropDay,
    /** Interval energy (kWh) of one device over the first `upToSlot` slots of `date` (0 for dataloggers). */
    deviceEnergy: (dev: SimDevice, date: string, upToSlot = SLOTS_PER_DAY) => {
      const p = powersOf(dev, date);
      let e = 0;
      if (p) for (let s = 0; s < Math.min(upToSlot, SLOTS_PER_DAY); s++) e += intervalOf(p[s]);
      return round(e, 3);
    },
    weatherDay: (date: string, upToSlot = SLOTS_PER_DAY) => weatherOfDay(date).slice(0, upToSlot),
    deviceDay,
    /** Site aggregate of a local day over `upToSlot` slots: INVERTERS ONLY (meters would double count). */
    siteDay(date: string, upToSlot = SLOTS_PER_DAY) {
      let energyKwh = 0;
      let peakPowerKw = 0;
      let irradiation = 0;
      const w = weatherOfDay(date);
      const n = Math.min(upToSlot, SLOTS_PER_DAY);
      for (let s = 0; s < n; s++) if (w[s].irradianceWm2 > 0) irradiation += (w[s].irradianceWm2 * SLOT_HOURS) / 1000;
      const arrays = inverters.map((i) => inverterPowers(i, date));
      for (let s = 0; s < n; s++) {
        let sum = 0;
        for (const a of arrays) { sum += a[s]; energyKwh += intervalOf(a[s]); }
        peakPowerKw = Math.max(peakPowerKw, sum);
      }
      return { energyKwh: round(energyKwh, 3), peakPowerKw: round(peakPowerKw, 3), irradiationKwhM2: round(irradiation, 3) };
    },
  };
}
export type Simulator = ReturnType<typeof createSimulator>;

const WIND_LABELS = ['B', 'ĐB', 'Đ', 'ĐN', 'N', 'TN', 'T', 'TB'] as const;
/** Simulated wind direction (compass label): deterministic per site, VN day and 2-hour block, so it is stable across reads. */
export function windDirectionAt(siteId: string, at: Date): string {
  const local = new Date(at.getTime() + 7 * 3_600_000).toISOString();
  return WIND_LABELS[Math.min(WIND_LABELS.length - 1, Math.floor(hash01(`wd|${siteId}|${local.slice(0, 10)}|${Number(local.slice(11, 13)) >> 1}`) * WIND_LABELS.length))];
}
