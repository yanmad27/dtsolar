import type { SeedStep } from '../seed-step';
import { SUMMARY_ROWS, SUMMARY_SITE_SLUG } from '../dtsolar-summaries';

/**
 * The 10 authored summary rows S1-S10 (spec section 8), upserted on the unique key (organization_id, screen, metric_key, scope_key, range_key).
 * Only for orgs with `demo_now`. A re-run writes identical JSON, which MySQL treats as no change (no `updated_at` bump).
 */
const step: SeedStep = {
  name: 'screen-summaries',
  async run({ ds, organizationId }) {
    const [org] = (await ds.query('SELECT demo_now FROM `organizations` WHERE `id` = ?', [organizationId])) as { demo_now: Date | null }[];
    if (!org?.demo_now) return;
    const [site] = (await ds.query('SELECT id FROM `sites` WHERE `organization_id` = ? AND `slug` = ? AND `deleted_at` IS NULL', [organizationId, SUMMARY_SITE_SLUG])) as { id: string }[];
    for (const r of SUMMARY_ROWS) {
      if (r.scope === 'site' && !site) continue;
      await ds.query(
        'INSERT INTO `demo_screen_summaries` (`organization_id`, `screen`, `metric_key`, `scope_key`, `range_key`, `value`) VALUES (?, ?, ?, ?, ?, CAST(? AS JSON)) ON DUPLICATE KEY UPDATE `value` = VALUES(`value`)',
        [organizationId, r.screen, r.metricKey, r.scope === 'org' ? 'org' : String(site.id), r.rangeKey, JSON.stringify(r.value)]);
    }
  },
};
export default step;
