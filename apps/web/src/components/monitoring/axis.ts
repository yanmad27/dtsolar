/** Display scale of a site's day view: MWp for sites of 1 MWp and up (design 06), kW below (a 200 kWp site would be a flat line in MWp). */
export type PowerUnit = 'MWp' | 'kW';
export const powerUnitOf = (capacityKwp: number): PowerUnit => (capacityKwp >= 1000 ? 'MWp' : 'kW');
/** kW → value in the display unit. */
export const toUnit = (kw: number, unit: PowerUnit): number => (unit === 'MWp' ? kw / 1000 : kw);

export interface YAxis { yMax: number; yTickStep: number }
const MAX_TICKS = 8;
const HEADROOM = 1.2;

/**
 * Y-axis for the day curve, in the display unit. Top = data max + 20 % headroom (capacity × 0.8 when the day has no data),
 * rounded up to a 1/2/5 × 10^k step chosen so at most 8 intervals show. 61 MWp → 0–80 step 10 (design 06); 160 kW → 0–200 step 50 … never clipped.
 */
export function dayAxis(dataMax: number, capacity: number, unit: PowerUnit = 'MWp'): YAxis {
  const base = Number.isFinite(dataMax) && dataMax > 0 ? dataMax : Number.isFinite(capacity) && capacity > 0 ? capacity * 0.8 : 1;
  const raw = base * HEADROOM;
  // the chart labels ticks with one decimal: never step finer than that (0,1 MWp / 1 kW), or labels repeat ("0,1 0,1 0,1")
  const minStep = unit === 'MWp' ? 0.1 : 1;
  const pow = 10 ** Math.floor(Math.log10(raw / MAX_TICKS));
  const step = [1, 2, 5, 10].map((m) => m * pow).find((s) => s >= minStep - 1e-9 && raw / s <= MAX_TICKS) ?? minStep * Math.ceil(raw / minStep / MAX_TICKS);
  const round = (v: number) => Number(v.toPrecision(12));
  return { yMax: round(Math.ceil(raw / step) * step), yTickStep: round(step) };
}
