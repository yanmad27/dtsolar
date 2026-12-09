import type { SeedStep } from '../seed-step';
import { LAST_DETECTION_AT, buildAlerts } from '../dtsolar-alerts';

const COLS = ['site_id', 'device_id', 'type', 'severity', 'status', 'title', 'description', 'detail', 'window_date', 'window_end', 'detected_at', 'last_detected_at', 'drop_pct',
  'baseline_value', 'current_value', 'unit', 'threshold_pct', 'expected_slots', 'current_slots', 'baseline_days', 'fixture_key', 'seen_at', 'sim_revision', 'simulated', 'created_at', 'updated_at'] as const;

/**
 * DTSOLAR's 12 AUTHORED alerts (spec 6; the detector is not run, severities and figures are fixture values), upserted on the
 * unique `(organization_id, fixture_key)`: a re-run rewrites identical values (MySQL reports no change, `updated_at` included) and an
 * old dev DB converges in place (same alert ids, so analyses and tickets keep pointing at them; an unkeyed row with the same dedup
 * key is adopted). Soft-deleted alerts are not resurrected. Only the old interim detector's artifacts (unkeyed, simulated, output_drop with the detector title, dated after demo_now) are soft-deleted; any other unkeyed alert is left alone. Also sets the "Cập nhật" time (`last_detection_at`).
 */
const step: SeedStep = {
  name: 'alerts',
  async run({ ds, organizationId }) {
    const sites = new Map(((await ds.query('SELECT id, slug FROM `sites` WHERE `organization_id` = ? AND `deleted_at` IS NULL', [organizationId])) as { id: string; slug: string }[]).map((s) => [s.slug, s.id]));
    const devices = new Map(((await ds.query('SELECT id, serial FROM `devices` WHERE `organization_id` = ? AND `deleted_at` IS NULL', [organizationId])) as { id: string; serial: string }[]).map((d) => [d.serial, d.id]));
    for (const a of buildAlerts()) {
      const siteId = sites.get(a.siteSlug);
      const deviceId = a.device ? devices.get(`${a.siteSlug.toUpperCase()}-${a.device}`) : null;
      if (!siteId || (a.device && !deviceId)) { console.warn(`Seed: alert ${a.key} skipped (site ${a.siteSlug} / device ${a.device} missing)`); continue; }
      const windowDate = new Date(a.detectedAt.getTime() + 7 * 3_600_000).toISOString().slice(0, 10);
      const drop = a.type === 'output_drop';
      const vals: unknown[] = [siteId, deviceId ?? null, a.type, a.severity, a.status, a.title, a.description, JSON.stringify(a.detail), windowDate, a.detectedAt, a.detectedAt, a.detectedAt,
        a.dropPct.toFixed(2), drop ? '100.000' : '0.000', drop ? (100 - a.dropPct).toFixed(3) : '0.000', 'kWh', '15.00', 288, 288, 7, a.key, a.seenAt, -1, 1,
        a.detectedAt, a.seenAt && a.seenAt > a.detectedAt ? a.seenAt : a.detectedAt];
      await ds.query(`INSERT INTO \`alerts\` (\`organization_id\`, ${COLS.map((c) => `\`${c}\``).join(', ')}) VALUES (?${', ?'.repeat(COLS.length)})
        ON DUPLICATE KEY UPDATE ${COLS.map((c) => `\`${c}\` = VALUES(\`${c}\`)`).join(', ')}`, [organizationId, ...vals]);
    }
    await ds.query(`UPDATE \`alerts\` a JOIN \`organizations\` o ON o.id = a.organization_id AND o.demo_now IS NOT NULL
      SET a.deleted_at = NOW(6) WHERE a.organization_id = ? AND a.fixture_key IS NULL AND a.deleted_at IS NULL AND a.detected_at > o.demo_now
        AND a.simulated = 1 AND a.type = 'output_drop' AND a.title = 'Sản lượng giảm bất thường'`, [organizationId]);
    await ds.query('UPDATE `organizations` SET `last_detection_at` = ? WHERE `id` = ? AND (`last_detection_at` IS NULL OR `last_detection_at` <> ?)', [LAST_DETECTION_AT, organizationId, LAST_DETECTION_AT]);
  },
};
export default step;
