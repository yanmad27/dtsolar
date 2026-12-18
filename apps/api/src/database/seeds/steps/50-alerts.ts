import type { SeedStep } from '../seed-step';
import { keepUpdatedAt } from '../seed-sql';
import { phs, quoteId } from '../../../core/sql';
import { keepSite } from '../demo-profile';
import { LAST_DETECTION_AT, buildAlerts } from '../dtsolar-alerts';

const COLS = ['site_id', 'device_id', 'type', 'severity', 'status', 'title', 'description', 'detail', 'window_date', 'window_end', 'detected_at', 'last_detected_at', 'drop_pct',
  'baseline_value', 'current_value', 'unit', 'threshold_pct', 'expected_slots', 'current_slots', 'baseline_days', 'fixture_key', 'seen_at', 'sim_revision', 'simulated', 'created_at', 'updated_at'] as const;

/**
 * DTSOLAR's 12 AUTHORED alerts (spec 6; the detector is not run, severities and figures are fixture values), upserted on the
 * unique `(organization_id, fixture_key)`: a re-run rewrites identical values (MySQL reports no change, `updated_at` included) and an
 * old dev DB converges in place (same alert ids, so analyses and tickets keep pointing at them; an unkeyed row with the same dedup
 * key is adopted). Soft-deleted alerts are not resurrected.  No cleanup of other alerts: live detection creates unkeyed simulated `output_drop` rows that no seed may delete (a DB seeded before F4d needs a fresh seed, see docs/STATUS.md). Also sets the "Cập nhật" time (`last_detection_at`).
 */
const step: SeedStep = {
  name: 'alerts',
  async run({ ds, organizationId, profile }) {
    const sites = new Map(((await ds.query('SELECT id, slug FROM sites WHERE organization_id = $1 AND telemetry_source = \'simulated\' AND deleted_at IS NULL', [organizationId])) as { id: string; slug: string }[]).map((s) => [s.slug, s.id]));
    const devices = new Map(((await ds.query('SELECT id, serial FROM devices WHERE organization_id = $1 AND deleted_at IS NULL', [organizationId])) as { id: string; serial: string }[]).map((d) => [d.serial, d.id]));
    // Authored alerts carry the site simulation's CURRENT revision (the telemetry step ran first), exactly as a detection run on this data would
    // stamp it. A hard-coded -1 never matched, so the first analysis 409'd until detect ran (#193). No simulation row = -1 (detection's own convention).
    const revisions = new Map(((await ds.query('SELECT site_id AS s, revision AS r FROM site_simulations WHERE organization_id = $1 AND deleted_at IS NULL', [organizationId])) as { s: string; r: number }[]).map((r) => [String(r.s), Number(r.r)]));
    for (const a of buildAlerts().filter((x) => keepSite(profile, x.siteSlug))) {
      const siteId = sites.get(a.siteSlug);
      const deviceId = a.device ? devices.get(`${a.siteSlug.toUpperCase()}-${a.device}`) : null;
      if (!siteId || (a.device && !deviceId)) { console.warn(`Seed: alert ${a.key} skipped (site ${a.siteSlug} / device ${a.device} missing)`); continue; }
      const windowDate = new Date(a.detectedAt.getTime() + 7 * 3_600_000).toISOString().slice(0, 10);
      const drop = a.type === 'output_drop';
      const vals: unknown[] = [siteId, deviceId ?? null, a.type, a.severity, a.status, a.title, a.description, JSON.stringify(a.detail), windowDate, a.detectedAt, a.detectedAt, a.detectedAt,
        a.dropPct.toFixed(2), drop ? '100.000' : '0.000', drop ? (100 - a.dropPct).toFixed(3) : '0.000', 'kWh', '15.00', 288, 288, 7, a.key, a.seenAt, revisions.get(String(siteId)) ?? -1, true,
        a.detectedAt, a.seenAt && a.seenAt > a.detectedAt ? a.seenAt : a.detectedAt];
      // `detail` is jsonb. The upsert rewrites only rows whose values differ (IS DISTINCT FROM), so a no-op re-run neither writes nor bumps updated_at.
      // A clash on the SECOND unique key (uq_alerts_dedup) now raises 23505; MySQL's ON DUPLICATE KEY silently overwrote whichever row matched first.
      const cols = ['organization_id', ...COLS];
      await keepUpdatedAt(ds, `INSERT INTO alerts (${cols.map(quoteId).join(', ')}) VALUES (${phs(cols.length).split(', ').map((p, i) => (cols[i] === 'detail' ? `${p}::jsonb` : p)).join(', ')})
        ON CONFLICT (organization_id, fixture_key) DO UPDATE SET ${COLS.map((c) => `${quoteId(c)} = EXCLUDED.${quoteId(c)}`).join(', ')}
        WHERE ${COLS.map((c) => `alerts.${quoteId(c)} IS DISTINCT FROM EXCLUDED.${quoteId(c)}`).join(' OR ')}`, [organizationId, ...vals]);
    }
    await ds.query('UPDATE organizations SET last_detection_at = $1 WHERE id = $2 AND last_detection_at IS DISTINCT FROM $1', [LAST_DETECTION_AT, organizationId]);
  },
};
export default step;
