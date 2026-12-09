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

export type UnavailableReason = 'no_expected_slots' | 'current_incomplete' | 'baseline_incomplete' | 'regenerating';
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

/**
 * Pure: `samples` of one device (UTC instants + interval energy) -> comparison for local `date` up to `until`.
 * Only slots present in BOTH the current day and the baseline days are compared (matched slot set M): a missing peak
 * slot today can never look like a drop. M must still cover >= 90 % of the expected window.
 */
export function compareWithTrailing(samples: { at: Date; kwh: number }[], date: string, until: Date): TrailingComparison {
  const slotIdx = (d: string, k: number) => slotsOfDay(d).slice(0, k).map((t) => t.getTime());
  const expected = slotsOfDay(date).filter((t) => t.getTime() <= until.getTime()).length;
  const byTime = new Map(samples.map((s) => [s.at.getTime(), s.kwh]));
  const none = { date, currentKwh: 0, trailingAvgKwh: 0, changePercent: null, expectedSlots: expected, currentSlots: 0, baselineDays: 0 };
  if (expected === 0) return { ...none, status: 'unavailable', reason: 'no_expected_slots' };
  const has = (d: string) => slotIdx(d, expected).map((ms) => byTime.has(ms));
  const cur = has(date);
  const curSlots = cur.filter(Boolean).length;
  const baseDays = Array.from({ length: SIM_TRAILING_DAYS }, (_, j) => has(addDays(date, -(j + 1)))).filter((h) => h.filter(Boolean).length >= expected * MIN_COVERAGE);
  const res = { date, currentKwh: 0, trailingAvgKwh: 0, expectedSlots: expected, currentSlots: curSlots, baselineDays: baseDays.length };
  if (curSlots < expected * MIN_COVERAGE) return { ...res, status: 'unavailable', reason: 'current_incomplete', changePercent: null };
  if (baseDays.length < MIN_BASELINE_DAYS) return { ...res, status: 'unavailable', reason: 'baseline_incomplete', changePercent: null };
  const matched = cur.map((c, i) => c && baseDays.every((h) => h[i]));
  if (matched.filter(Boolean).length < expected * MIN_COVERAGE) return { ...res, status: 'unavailable', reason: 'baseline_incomplete', changePercent: null };
  const sumOn = (d: string) => slotIdx(d, expected).reduce((t, ms, i) => t + (matched[i] ? (byTime.get(ms) as number) : 0), 0);
  const currentKwh = sumOn(date);
  const trailingAvgKwh = baseDays.length ? Array.from({ length: SIM_TRAILING_DAYS }, (_, j) => addDays(date, -(j + 1))).filter((d) => has(d).filter(Boolean).length >= expected * MIN_COVERAGE).reduce((t, d) => t + sumOn(d), 0) / baseDays.length : 0;
  if (trailingAvgKwh <= 0) return { ...res, status: 'unavailable', reason: 'baseline_incomplete', changePercent: null };
  return { ...res, currentKwh, trailingAvgKwh, status: 'ok', changePercent: ((currentKwh - trailingAvgKwh) / trailingAvgKwh) * 100 };
}

/** DB wrapper (org-scoped): one device of one org, local `date`, evaluated at `now` (a past date is evaluated over the whole day). */
export async function inverterTrailingComparison(m: EntityManager, organizationId: string, deviceId: string, date: string, now: Date): Promise<TrailingComparison> {
  const from = localDayStart(addDays(date, -SIM_TRAILING_DAYS));
  const to = new Date(localDayStart(date).getTime() + 86_400_000);
  const rows: { t: Date; e: string }[] = await m.query(
    'SELECT `recorded_at` AS t, `energy_interval_kwh` AS e FROM `telemetry_samples` WHERE `organization_id` = ? AND `device_id` = ? AND `recorded_at` >= ? AND `recorded_at` < ? ORDER BY `recorded_at`',
    [organizationId, deviceId, sqlDateTime(from), sqlDateTime(to)],
  );
  const pending = (await m.query("SELECT 1 AS x FROM `site_simulations` sm JOIN `devices` d ON d.`site_id` = sm.`site_id` AND d.`organization_id` = sm.`organization_id` WHERE d.`id` = ? AND sm.`organization_id` = ? AND sm.`generation_status` = 'pending'", [deviceId, organizationId])).length > 0;
  if (pending) return { date, status: 'unavailable', reason: 'regenerating', currentKwh: 0, trailingAvgKwh: 0, changePercent: null, expectedSlots: 0, currentSlots: 0, baselineDays: 0 }; // a regeneration is in flight: stored values may be mixed
  return compareWithTrailing(rows.map((r) => ({ at: new Date(r.t), kwh: Number(r.e) })), date, localDateOf(now) > date ? to : now);
}
