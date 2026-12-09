import type { EntityManager } from 'typeorm';
import { SIM_TRAILING_DAYS } from './sim-model';
import { addDays, localDateOf, localDayStart, sqlDateTime } from './time';

/**
 * Detection window for D5 (output drop). Compare ONE inverter's energy of local day D, from 00:00 up to the evaluation
 * time (a complete day: the whole day), with the mean of the same elapsed window on the 7 days before D, using the
 * stored `energy_interval_kwh`. The scenario guarantees a drop of exactly `dropPercent` on:
 *   - `today` (UTC+7, the default UI date), and
 *   - the latest COMPLETE day (yesterday),
 * for the scenario's affected inverter (2nd inverter), at ANY evaluation time of those days. A healthy day gives ~0 %.
 * Recommended D5 rule: raise when the result is <= -15 %; evaluate both `today` and `today - 1`.
 */
export const OUTPUT_DROP_DETECTION_WINDOW = { trailingDays: SIM_TRAILING_DAYS, evaluate: ['today', 'latest_complete_day'] as const, suggestedThresholdPercent: -15 };

export interface TrailingComparison {
  date: string;
  /** Energy of `date` over the compared window (kWh). */
  currentKwh: number;
  /** Mean energy of the same window on the 7 days before (kWh); days without samples are excluded from the mean. */
  trailingAvgKwh: number;
  /** (current - trailing) / trailing x 100; negative = drop; null when there is no baseline. */
  changePercent: number | null;
}

/** Pure: `samples` of one device (UTC instants + interval energy) -> comparison for local `date` up to `until`. */
export function compareWithTrailing(samples: { at: Date; kwh: number }[], date: string, until: Date): TrailingComparison {
  const start = localDayStart(date).getTime();
  const elapsed = Math.min(until.getTime(), start + 86_400_000 - 1) - start;
  const windowKwh = (dayStart: number) => samples.filter((s) => s.at.getTime() >= dayStart && s.at.getTime() <= dayStart + elapsed).reduce((t, s) => t + s.kwh, 0);
  const has = (dayStart: number) => samples.some((s) => s.at.getTime() >= dayStart && s.at.getTime() <= dayStart + elapsed);
  const prior = Array.from({ length: SIM_TRAILING_DAYS }, (_, j) => localDayStart(addDays(date, -(j + 1))).getTime()).filter(has).map(windowKwh);
  const currentKwh = windowKwh(start);
  const trailingAvgKwh = prior.length ? prior.reduce((a, b) => a + b, 0) / prior.length : 0;
  return { date, currentKwh, trailingAvgKwh, changePercent: trailingAvgKwh > 0 ? ((currentKwh - trailingAvgKwh) / trailingAvgKwh) * 100 : null };
}

/** DB wrapper (org-scoped): one device of one org, local `date`, evaluated at `now` (default today up to now). */
export async function inverterTrailingComparison(m: EntityManager, organizationId: string, deviceId: string, date: string, now = new Date()): Promise<TrailingComparison> {
  const from = localDayStart(addDays(date, -SIM_TRAILING_DAYS));
  const to = new Date(localDayStart(date).getTime() + 86_400_000);
  const rows: { t: Date; e: string }[] = await m.query(
    'SELECT `recorded_at` AS t, `energy_interval_kwh` AS e FROM `telemetry_samples` WHERE `organization_id` = ? AND `device_id` = ? AND `recorded_at` >= ? AND `recorded_at` < ? ORDER BY `recorded_at`',
    [organizationId, deviceId, sqlDateTime(from), sqlDateTime(to)],
  );
  return compareWithTrailing(rows.map((r) => ({ at: new Date(r.t), kwh: Number(r.e) })), date, date === localDateOf(now) || date > localDateOf(now) ? now : to);
}
