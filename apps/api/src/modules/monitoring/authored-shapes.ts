/** Runtime validation of the authored `demo_screen_summaries` values (S6-S10). An invalid value parses to null = "absent" (domain data is served). */
type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const str = (v: unknown): v is string => typeof v === 'string' && v.length > 0;
const HOUR_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export interface AuthoredCapacity { capacityKwp: number }
export interface AuthoredToday { powerMwp: number; powerDeltaMwp: number; powerDeltaPct: number; energyMwh: number; energyDeltaPct: number; energyDeltaLabel: string }
export interface AuthoredCurve { hours: string[]; values: number[]; totalMwh: number; deltaPct: number; compareDate: string; tooltip?: { hour: string; prPct: number } }
export interface AuthoredWeather { tempC: number; condition: string; humidityPct: number; windMs: number; windDir: string; irradianceWm2: number }
export interface AuthoredEvent { at: string; tone: string; title: string; text: string }

export const parseCapacity = (v: unknown): AuthoredCapacity | null => (isObj(v) && num(v.capacityKwp) && v.capacityKwp > 0 ? { capacityKwp: v.capacityKwp } : null);

export function parseToday(v: unknown): AuthoredToday | null {
  if (!isObj(v) || !num(v.powerMwp) || !num(v.powerDeltaMwp) || !num(v.powerDeltaPct) || !num(v.energyMwh) || !num(v.energyDeltaPct) || v.energyDeltaPct <= -100 || !str(v.energyDeltaLabel)) return null;
  return { powerMwp: v.powerMwp, powerDeltaMwp: v.powerDeltaMwp, powerDeltaPct: v.powerDeltaPct, energyMwh: v.energyMwh, energyDeltaPct: v.energyDeltaPct, energyDeltaLabel: v.energyDeltaLabel };
}

export function parseCurve(v: unknown): AuthoredCurve | null {
  if (!isObj(v) || !Array.isArray(v.hours) || !Array.isArray(v.values) || !num(v.totalMwh) || !num(v.deltaPct) || !str(v.compareDate) || !DATE_RE.test(v.compareDate)) return null;
  if (!v.hours.length || v.hours.length !== v.values.length || !v.hours.every((h) => typeof h === 'string' && HOUR_RE.test(h)) || !v.values.every(num)) return null;
  let tooltip: AuthoredCurve['tooltip'];
  if (v.tooltip !== undefined) {
    if (!isObj(v.tooltip) || typeof v.tooltip.hour !== 'string' || !HOUR_RE.test(v.tooltip.hour) || !num(v.tooltip.prPct)) return null;
    tooltip = { hour: v.tooltip.hour, prPct: v.tooltip.prPct };
  }
  return { hours: v.hours as string[], values: v.values as number[], totalMwh: v.totalMwh, deltaPct: v.deltaPct, compareDate: v.compareDate, tooltip };
}

export function parseWeather(v: unknown): AuthoredWeather | null {
  if (!isObj(v) || !num(v.tempC) || !str(v.condition) || !num(v.humidityPct) || !num(v.windMs) || !str(v.windDir) || !num(v.irradianceWm2)) return null;
  return { tempC: v.tempC, condition: v.condition, humidityPct: v.humidityPct, windMs: v.windMs, windDir: v.windDir, irradianceWm2: v.irradianceWm2 };
}

export function parseEvents(v: unknown): AuthoredEvent[] | null {
  if (!Array.isArray(v)) return null;
  const out: AuthoredEvent[] = [];
  for (const e of v) {
    if (!isObj(e) || !str(e.at) || Number.isNaN(new Date(e.at).getTime()) || !str(e.tone) || !str(e.title) || typeof e.text !== 'string') return null;
    out.push({ at: e.at, tone: e.tone, title: e.title, text: e.text });
  }
  return out;
}
