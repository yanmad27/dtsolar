import { SLOT_HOURS } from './time';

/**
 * Energy and PR rules (single source of truth, unit-tested).
 *
 * - `energyIntervalKwh` = energy produced in ONE sample interval (kWh); safe to SUM.
 * - `energyTotalKwh`   = lifetime meter counter (kWh); monotonic; NEVER summed (use differences only).
 * - Site energy = sum of interval energy of INVERTERS ONLY. A grid meter reads the same electrons again and a
 *   datalogger produces nothing, so adding them would double count.
 * - Irradiance samples are instantaneous W/m²; irradiation (kWh/m²) = Σ W/m² × interval hours / 1000.
 * - PR (performance ratio, IEC 61724) = E_ac[kWh] / (P_stc[kWp] × H[kWh/m²]) with G_stc = 1 kW/m². Null (never NaN or
 *   Infinity) when capacity ≤ 0, irradiation ≤ 0 or an input is not finite (e.g. night, no data).
 */
export type DeviceKind = 'inverter' | 'meter' | 'datalogger';
export interface EnergySample { deviceType: DeviceKind; energyIntervalKwh: number }

export const isFiniteNum = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);
export const round = (n: number, p: number): number => { const f = 10 ** p; return Math.round(n * f) / f; };

export function sumSiteEnergyKwh(samples: readonly EnergySample[]): number {
  let t = 0;
  for (const s of samples) if (s.deviceType === 'inverter' && isFiniteNum(s.energyIntervalKwh)) t += s.energyIntervalKwh;
  return t;
}

export function irradiationKwhM2(irradianceWm2: readonly number[], intervalHours = SLOT_HOURS): number {
  let t = 0;
  for (const g of irradianceWm2) if (isFiniteNum(g) && g > 0) t += (g * intervalHours) / 1000;
  return t;
}

/** Period PR in percent, or null. */
export function performanceRatioPercent(energyKwh: number, capacityKwp: number, irradiationKwhM2Value: number): number | null {
  if (!isFiniteNum(energyKwh) || !isFiniteNum(capacityKwp) || !isFiniteNum(irradiationKwhM2Value)) return null;
  if (capacityKwp <= 0 || irradiationKwhM2Value <= 0 || energyKwh < 0) return null;
  const pr = (energyKwh / (capacityKwp * irradiationKwhM2Value)) * 100;
  return isFiniteNum(pr) ? pr : null;
}

/** Instantaneous PR (%) from power (kW) and irradiance (W/m²); null below 20 W/m² where the ratio is meaningless. */
export function instantPrPercent(powerKw: number, capacityKwp: number, irradianceWm2: number): number | null {
  if (!isFiniteNum(powerKw) || !isFiniteNum(capacityKwp) || !isFiniteNum(irradianceWm2)) return null;
  if (capacityKwp <= 0 || irradianceWm2 < 20) return null;
  const pr = (powerKw / (capacityKwp * (irradianceWm2 / 1000))) * 100;
  return isFiniteNum(pr) ? pr : null;
}

/** Percentage change `(cur - base) / base`; null when base is 0/invalid. */
export const changePercent = (cur: number, base: number): number | null => (isFiniteNum(cur) && isFiniteNum(base) && base > 0 ? ((cur - base) / base) * 100 : null);
