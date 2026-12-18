import type { SeedStep } from '../seed-step';
import { phs } from '../../../core/sql';
import { keepSite } from '../demo-profile';
import { buildAlerts } from '../dtsolar-alerts';

/**
 * Per-user "seen" marks (the bell, F3) for the authored alerts that spec 6 gives a `seen_at`, for EVERY DTSOLAR user: only alerts #1-#3 stay
 * unseen, so each user sees `unseenCount = 3`. Fixture-owned: marks on the unseen alerts (#1-#3) are removed so a reseed restores the bell to 3; marks on the others are insert-only; `created_at` = the seen time.
 */
const step: SeedStep = {
  name: 'alert-seen',
  async run({ ds, organizationId: org, profile }) {
    const fx = buildAlerts().filter((a) => keepSite(profile, a.siteSlug));
    const users = (await ds.query('SELECT id FROM users WHERE organization_id = $1 AND deleted_at IS NULL', [org])) as { id: string }[];
    const alerts = new Map(((await ds.query('SELECT fixture_key k, id FROM alerts WHERE organization_id = $1 AND deleted_at IS NULL AND fixture_key IS NOT NULL', [org])) as { k: string; id: string }[]).map((a) => [a.k, a.id]));
    const unseen = fx.filter((a) => !a.seenAt).map((a) => alerts.get(a.key)).filter((x): x is string => !!x);
    if (unseen.length) await ds.query('DELETE FROM alert_seen_states WHERE organization_id = $1 AND alert_id = ANY($2::bigint[])', [org, unseen]); // bell = 3 again after a reseed
    const rows: unknown[][] = [];
    for (const a of fx) {
      const alertId = alerts.get(a.key);
      if (alertId && a.seenAt) for (const u of users) rows.push([org, u.id, alertId, a.seenAt, a.seenAt]);
    }
    for (let i = 0; i < rows.length; i += 200) {
      const part = rows.slice(i, i + 200);
      await ds.query(`INSERT INTO alert_seen_states (organization_id, user_id, alert_id, seen_at, created_at) VALUES ${part.map((_, r) => `(${phs(5, r * 5 + 1)})`).join(', ')} ON CONFLICT (organization_id, user_id, alert_id) DO NOTHING`, part.flat());
    }
  },
};
export default step;
