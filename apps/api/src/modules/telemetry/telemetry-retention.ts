import type { DataSource } from 'typeorm';
import type { AppEnv } from '../../config/env';
import type { Clock } from '../../core/clock';
import { sqlDateTime } from './time';

export type RetentionConfig = Pick<AppEnv, 'telemetryRetentionMode' | 'telemetryRawRetentionDays' | 'telemetryRetentionBatchSize' | 'telemetryRetentionMaxBatches'>;

export interface RetentionResult {
  /** `off`: nothing computed. `dry-run`: counts are rows that WOULD be deleted, nothing is deleted. `delete`: counts are deleted rows. */
  mode: RetentionConfig['telemetryRetentionMode'];
  retentionDays: number;
  orgs: number;
  /** Orgs on a frozen demo clock (`organizations.demo_now`): never purged. */
  skippedFrozen: number;
  /** Orgs where at least one table hit the per-run batch cap (the next run continues). */
  truncatedOrgs: number;
  telemetrySamples: number;
  siteWeatherSamples: number;
  /** Rows deleted per organization id (only orgs with deletions). */
  perOrg: Record<string, { telemetrySamples: number; siteWeatherSamples: number }>;
}

/**
 * Key-based batches, NOT `ctid IN (...)`: on a hypertable `ctid` is only unique inside one chunk, so a ctid match could hit rows of other chunks.
 * The inner SELECT uses `(organization_id, recorded_at)`; the outer join uses the primary key plus `organization_id` as a tenant guard.
 */
const TABLES = [
  { key: 'telemetrySamples', count: 'SELECT COUNT(*)::int AS n FROM telemetry_samples WHERE organization_id = $1 AND recorded_at < $2', sql: `DELETE FROM telemetry_samples t USING (SELECT device_id, recorded_at FROM telemetry_samples WHERE organization_id = $1 AND recorded_at < $2 ORDER BY recorded_at LIMIT $3) d WHERE t.organization_id = $1 AND t.device_id = d.device_id AND t.recorded_at = d.recorded_at` },
  { key: 'siteWeatherSamples', count: 'SELECT COUNT(*)::int AS n FROM site_weather_samples WHERE organization_id = $1 AND recorded_at < $2', sql: `DELETE FROM site_weather_samples t USING (SELECT site_id, recorded_at FROM site_weather_samples WHERE organization_id = $1 AND recorded_at < $2 ORDER BY recorded_at LIMIT $3) d WHERE t.organization_id = $1 AND t.site_id = d.site_id AND t.recorded_at = d.recorded_at` },
] as const;

/**
 * Mode `delete` removes raw telemetry older than `retentionDays` per organization (`dry-run`, the default, only counts; `off` does nothing): cutoff = the org's own "now" minus N days (`Clock`, #22).
 * An org on a frozen demo clock is skipped entirely (its data is anchored to `demo_now`, a wall-clock cutoff would wipe it).
 * `now` overrides real time for orgs on the real clock and `onlyOrgs` restricts the run (tests); production passes neither. Idempotent; daily aggregates are untouched.
 */
export async function purgeRawTelemetry(ds: DataSource, clock: Clock, cfg: RetentionConfig, now?: Date, onlyOrgs?: string[]): Promise<RetentionResult> {
  const res: RetentionResult = { mode: cfg.telemetryRetentionMode, retentionDays: cfg.telemetryRawRetentionDays, orgs: 0, skippedFrozen: 0, truncatedOrgs: 0, telemetrySamples: 0, siteWeatherSamples: 0, perOrg: {} };
  if (cfg.telemetryRetentionMode === 'off') return res;
  const orgs: { id: string }[] = await (onlyOrgs ? ds.query('SELECT id FROM organizations WHERE id = ANY($1::bigint[]) ORDER BY id', [onlyOrgs]) : ds.query('SELECT id FROM organizations ORDER BY id'));
  for (const { id: org } of orgs) {
    res.orgs++;
    if (await clock.demoNow(org)) { res.skippedFrozen++; continue; }
    const cutoff = sqlDateTime(new Date((now ?? new Date()).getTime() - cfg.telemetryRawRetentionDays * 86_400_000));
    let truncated = false;
    for (const t of TABLES) {
      let n = 0;
      let batches = 0;
      if (cfg.telemetryRetentionMode !== 'delete') n = Number((await ds.query(t.count, [org, cutoff]))[0].n);
      else for (;;) {
        if (batches >= cfg.telemetryRetentionMaxBatches) { truncated = true; break; }
        batches++;
        const [, count] = (await ds.query(t.sql, [org, cutoff, cfg.telemetryRetentionBatchSize])) as [unknown, number];
        n += count;
        if (count < cfg.telemetryRetentionBatchSize) break;
      }
      if (n) { res[t.key] += n; (res.perOrg[org] ??= { telemetrySamples: 0, siteWeatherSamples: 0 })[t.key] += n; }
    }
    if (truncated) res.truncatedOrgs++;
  }
  return res;
}
