import type { SeedStep } from '../seed-step';
import { keepUpdatedAt } from '../seed-sql';
import { phs, quoteId } from '../../../core/sql';
import { keepSite } from '../demo-profile';
import { FIXTURE_ANALYZER, buildAlerts, buildAnalyses } from '../dtsolar-alerts';

const COLS = ['alert_id', 'version', 'cause_code', 'cause', 'confidence', 'evidence', 'explanation', 'evidence_summary', 'recommendations', 'window', 'coverage', 'analyzer_version', 'input_hash', 'simulated', 'created_at', 'updated_at'] as const;

/**
 * Version 1 (`fixture-v1`) of every authored alert, upserted on `(organization_id, alert_id, version)`: an old dev DB's rule-based v1
 * of the fixture alert is rewritten in place (tickets keep referencing the same analysis id). The seed owns ONLY the `(alert, version 1)` slot of the twelve authored
 * alerts and never deletes or renumbers anything: later versions (live re-runs, developer work) and the tickets pointing at them are left untouched. The API numbers a new
 * version `MAX(version) + 1`, so a developer version lands above v1 whenever v1 exists. (An API analysis on an alert that had none would itself be v1, which is why the seed runs first and claims that slot.) On a fresh DB v1 is the only (hence latest) version.
 */
const step: SeedStep = {
  name: 'analyses',
  async run({ ds, organizationId, profile }) {
    const alerts = new Map(((await ds.query('SELECT id, fixture_key FROM alerts WHERE organization_id = $1 AND deleted_at IS NULL AND fixture_key IS NOT NULL', [organizationId])) as { id: string; fixture_key: string }[]).map((a) => [a.fixture_key, a.id]));
    const kept = new Set(buildAlerts().filter((a) => keepSite(profile, a.siteSlug)).map((a) => a.key));
    for (const x of buildAnalyses().filter((a) => kept.has(a.alertKey))) {
      const alertId = alerts.get(x.alertKey);
      if (!alertId) continue;
      const vals = [alertId, 1, x.causeCode, x.cause, x.confidence, JSON.stringify(x.evidence), x.explanation, x.evidenceSummary, JSON.stringify(x.recommendations),
        JSON.stringify(x.window), JSON.stringify(x.coverage), FIXTURE_ANALYZER, `${FIXTURE_ANALYZER}:${x.alertKey}`, true, x.createdAt, x.createdAt];
      const cols = ['organization_id', ...COLS];
      const JSONB = ['evidence', 'recommendations', 'window', 'coverage'];
      const upd = COLS.filter((c) => c !== 'alert_id' && c !== 'version');
      await keepUpdatedAt(ds, `INSERT INTO alert_analyses (${cols.map(quoteId).join(', ')}) VALUES (${phs(cols.length).split(', ').map((p, i) => (JSONB.includes(cols[i]) ? `${p}::jsonb` : p)).join(', ')})
        ON CONFLICT (organization_id, alert_id, version) DO UPDATE SET ${upd.map((c) => `${quoteId(c)} = EXCLUDED.${quoteId(c)}`).join(', ')}
        WHERE ${upd.map((c) => `alert_analyses.${quoteId(c)} IS DISTINCT FROM EXCLUDED.${quoteId(c)}`).join(' OR ')}`, [organizationId, ...vals]);
    }
  },
};
export default step;
