import { MIN_BASELINE_DAYS, MIN_COVERAGE } from '../telemetry/trailing-comparison';
import { SIM_TRAILING_DAYS } from '../telemetry/sim-model';
import { addDays, slotsOfDay } from '../telemetry/time';

export interface SeriesPoint { at: Date; v: number }
export interface SeriesMeasure { current: number; baseline: number; coveragePct: number; baselineDays: number }

/**
 * Pure: one series (UTC instants + value) -> `sum` or `mean` of local day `date` up to `until` vs the same slots of the
 * covered days among the 7 before. Same matched-slot rule as the energy comparison: only slots present on `date` AND on
 * every covered baseline day count, and they must still cover >= 90 % of the elapsed window. Otherwise null (no evidence).
 */
export function measureSeries(points: SeriesPoint[], date: string, until: Date, kind: 'sum' | 'mean'): SeriesMeasure | null {
  const expected = slotsOfDay(date).filter((t) => t.getTime() <= until.getTime()).length;
  if (expected === 0) return null;
  const byTime = new Map(points.map((p) => [p.at.getTime(), p.v]));
  const slots = (d: string) => slotsOfDay(d).slice(0, expected).map((t) => t.getTime());
  const cur = slots(date);
  const days = Array.from({ length: SIM_TRAILING_DAYS }, (_, j) => slots(addDays(date, -(j + 1)))).filter((s) => s.filter((ms) => byTime.has(ms)).length >= expected * MIN_COVERAGE);
  if (days.length < MIN_BASELINE_DAYS) return null;
  const matched = cur.map((ms, i) => byTime.has(ms) && days.every((s) => byTime.has(s[i])));
  const n = matched.filter(Boolean).length;
  if (n < expected * MIN_COVERAGE) return null;
  const agg = (s: number[]) => { const vals = s.filter((_, i) => matched[i]).map((ms) => byTime.get(ms) as number); const t = vals.reduce((a, b) => a + b, 0); return kind === 'sum' ? t : t / vals.length; };
  return { current: agg(cur), baseline: days.reduce((t, s) => t + agg(s), 0) / days.length, coveragePct: Math.round((n / expected) * 1000) / 10, baselineDays: days.length };
}
