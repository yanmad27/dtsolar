import type { SeedStep } from '../seed-step';
import { FIXTURE_ANALYZER, buildAnalyses } from '../dtsolar-alerts';

const COLS = ['alert_id', 'version', 'cause_code', 'cause', 'confidence', 'evidence', 'explanation', 'evidence_summary', 'recommendations', 'window', 'coverage', 'analyzer_version', 'input_hash', 'simulated', 'created_at', 'updated_at'] as const;

/**
 * Version 1 (`fixture-v1`) of every authored alert, upserted on `(organization_id, alert_id, version)`: an old dev DB's rule-based v1
 * of the fixture alert is rewritten in place (tickets reference the analysis id), later versions from live re-runs are left alone.
 */
const step: SeedStep = {
  name: 'analyses',
  async run({ ds, organizationId }) {
    const alerts = new Map(((await ds.query('SELECT id, fixture_key FROM `alerts` WHERE `organization_id` = ? AND `deleted_at` IS NULL AND `fixture_key` IS NOT NULL', [organizationId])) as { id: string; fixture_key: string }[]).map((a) => [a.fixture_key, a.id]));
    for (const x of buildAnalyses()) {
      const alertId = alerts.get(x.alertKey);
      if (!alertId) continue;
      const vals = [alertId, 1, x.causeCode, x.cause, x.confidence, JSON.stringify(x.evidence), x.explanation, x.evidenceSummary, JSON.stringify(x.recommendations),
        JSON.stringify(x.window), JSON.stringify(x.coverage), FIXTURE_ANALYZER, `${FIXTURE_ANALYZER}:${x.alertKey}`, 1, x.createdAt, x.createdAt];
      await ds.query(`INSERT INTO \`alert_analyses\` (\`organization_id\`, ${COLS.map((c) => `\`${c}\``).join(', ')}) VALUES (?${', ?'.repeat(COLS.length)})
        ON DUPLICATE KEY UPDATE ${COLS.filter((c) => c !== 'alert_id' && c !== 'version').map((c) => `\`${c}\` = VALUES(\`${c}\`)`).join(', ')}`, [organizationId, ...vals]);
    }
  },
};
export default step;
