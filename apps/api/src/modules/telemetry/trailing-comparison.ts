import type { EntityManager } from 'typeorm';
import { SIM_TRAILING_DAYS } from './sim-model';
import { addDays, localDateOf, localDayStart, slotsOfDay, sqlDateTime } from './time';

/**
 * Detection window for D5 (output drop). Compare ONE inverter's energy of local day D, from the first slot up to the
 * evaluation time (a complete day: the whole day), with the mean of the SAME elapsed slots on the 7 days before D, using the
 * stored `energy_interval_kwh`. Only equal elapsed windows are compared.
 *
 * The scenario guarantees a drop of exactly `dropPercent` ONLY on the anchor day and the day before it (for the
 * affected inverter, at any evaluation time of those days). The window does not move by itself: after the arming day
 * plus one, `today` is healthy and the drop is re-armed with `POST /sites/:id/telemetry/simulate`. A healthy day gives ~0 %.
 *
 * Missing data is never a drop: when the current window or the baseline is not covered by samples the result is
 * `status: 'unavailable'` with a reason and `changePercent: null`. Recommended D5 rule: raise on status `ok` and change <= -15 %.
 */
export const OUTPUT_DROP_DETECTION_WINDOW = { trailingDays: SIM_TRAILING_DAYS, evaluate: ['today', 'latest_complete_day'] as const, suggestedThresholdPercent: -15 };
/** A window counts as covered when at least this share of its expected slots has a sample. */
export const MIN_COVERAGE = 0.9;
/** Baseline days (of 7) that must be covered. */
export const MIN_BASELINE_DAYS = 5;

export type UnavailableReason = 'no_expected_slots' | 'current_incomplete' | 'baseline_incomplete';
export interface TrailingComparison {
  date: string;
  status: 'ok' | 'unavailable';
  reason?: UnavailableReason;
  /** Energy of `date` over the compared window (kWh). */
  currentKwh: number;
  /** Mean energy of the same window over the covered baseline days (kWh). */
  trailingAvgKwh: number;
  /** (current - trailing) / trailing x 100; negative = drop; null unless status is `ok`. */
  changePercent: number | null;
  /** Slots expected in the window / found for `date` / baseline days that were covered. */
  expectedSlots: number;
  currentSlots: number;
  baselineDays: number;
}

/** Pure: `samples` of one device (UTC instants + interval energy) -> comparison for local `date` up to `until`. */
export function compareWithTrailing(samples: { at: Date; kwh: number }[], date: string, until: Date): TrailingComparison {
  const slotsOf = (d: string, k: number) => slotsOfDay(d).slice(0, k).map((t) => t.getTime());
  const expected = slotsOfDay(date).filter((t) => t.getTime() <= until.getTime()).length;
  const byTime = new Map(samples.map((s) => [s.at.getTime(), s.kwh]));
  const window = (d: string) => { const hit = slotsOf(d, expected).filter((t) => byTime.has(t)); return { n: hit.length, kwh: hit.reduce((t, ms) => t + (byTime.get(ms) as number), 0) }; };
  const none = { date, currentKwh: 0, trailingAvgKwh: 0, changePercent: null, expectedSlots: expected, currentSlots: 0, baselineDays: 0 };
  if (expected === 0) return { ...none, status: 'unavailable', reason: 'no_expected_slots' };
  const cur = window(date);
  const base = Array.from({ length: SIM_TRAILING_DAYS }, (_, j) => window(addDays(date, -(j + 1)))).filter((w) => w.n >= expected * MIN_COVERAGE);
  const trailingAvgKwh = base.length ? base.reduce((t, w) => t + w.kwh, 0) / base.length : 0;
  const res = { date, currentKwh: cur.kwh, trailingAvgKwh, expectedSlots: expected, currentSlots: cur.n, baselineDays: base.length };
  if (cur.n < expected * MIN_COVERAGE) return { ...res, status: 'unavailable', reason: 'current_incomplete', changePercent: null };
  if (base.length < MIN_BASELINE_DAYS || trailingAvgKwh <= 0) return { ...res, status: 'unavailable', reason: 'baseline_incomplete', changePercent: null };
  return { ...res, status: 'ok', changePercent: ((cur.kwh - trailingAvgKwh) / trailingAvgKwh) * 100 };
}

/** DB wrapper (org-scoped): one device of one org, local `date`, evaluated at `now` (a past date is evaluated over the whole day). */
export async function inverterTrailingComparison(m: EntityManager, organizationId: string, deviceId: string, date: string, now: Date): Promise<TrailingComparison> {
  const from = localDayStart(addDays(date, -SIM_TRAILING_DAYS));
  const to = new Date(localDayStart(date).getTime() + 86_400_000);
  const rows: { t: Date; e: string }[] = await m.query(
    'SELECT `recorded_at` AS t, `energy_interval_kwh` AS e FROM `telemetry_samples` WHERE `organization_id` = ? AND `device_id` = ? AND `recorded_at` >= ? AND `recorded_at` < ? ORDER BY `recorded_at`',
    [organizationId, deviceId, sqlDateTime(from), sqlDateTime(to)],
  );
  return compareWithTrailing(rows.map((r) => ({ at: new Date(r.t), kwh: Number(r.e) })), date, localDateOf(now) > date ? to : now);
}
