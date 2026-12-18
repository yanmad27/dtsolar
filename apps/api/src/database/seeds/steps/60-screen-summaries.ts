import type { SeedStep } from '../seed-step';
import { keepSummaryRow } from '../demo-profile';
import { RETIRED_SITE_METRIC_KEYS, SUMMARY_ROWS, SUMMARY_SITE_SLUG } from '../dtsolar-summaries';

/**
 * The 7 live authored summary rows S1-S5, S9, S10 (S6-S8 retired, #157) (spec section 8), upserted on the unique key (organization_id, screen, metric_key, scope_key, range_key).
 * Only for orgs with `demo_now`. A re-run writes identical JSON, which MySQL treats as no change (no `updated_at` bump).
 */
const step: SeedStep = {
  name: 'screen-summaries',
  async run({ ds, organizationId, profile }) {
    const [org] = (await ds.query('SELECT demo_now FROM organizations WHERE id = $1', [organizationId])) as { demo_now: Date | null }[];
    if (!org?.demo_now) return;
    const [site] = (await ds.query('SELECT id FROM sites WHERE organization_id = $1 AND telemetry_source = \'simulated\' AND slug = $2 AND deleted_at IS NULL', [organizationId, SUMMARY_SITE_SLUG])) as { id: string }[];
    if (site) await ds.query('DELETE FROM demo_screen_summaries WHERE organization_id = $1 AND screen = \'monitoring\' AND scope_key = $2 AND range_key = \'D20\' AND metric_key = ANY($3::text[])', [organizationId, String(site.id), [...RETIRED_SITE_METRIC_KEYS]]);
    for (const r of SUMMARY_ROWS) {
      if (r.scope === 'site' && !site) continue;
      if (!keepSummaryRow(profile, r.row)) continue; // minimal: no mock-fleet org rows (never deleted here)
      await ds.query(
        'INSERT INTO demo_screen_summaries (organization_id, screen, metric_key, scope_key, range_key, "value") VALUES ($1, $2, $3, $4, $5, $6::jsonb) ON CONFLICT (organization_id, screen, metric_key, scope_key, range_key) DO UPDATE SET "value" = EXCLUDED."value" WHERE demo_screen_summaries."value" IS DISTINCT FROM EXCLUDED."value"',
        [organizationId, r.screen, r.metricKey, r.scope === 'org' ? 'org' : String(site.id), r.rangeKey, JSON.stringify(r.value)]);
    }
  },
};
export default step;
