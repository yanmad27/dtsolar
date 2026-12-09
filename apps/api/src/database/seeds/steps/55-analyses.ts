import type { SeedStep } from '../seed-step';
import { FIXTURE_ANALYZER, buildAnalyses } from '../dtsolar-alerts';

const COLS = ['alert_id', 'version', 'cause_code', 'cause', 'confidence', 'evidence', 'explanation', 'evidence_summary', 'recommendations', 'window', 'coverage', 'analyzer_version', 'input_hash', 'simulated', 'created_at', 'updated_at'] as const;

/**
 * Version 1 (`fixture-v1`) of every authored alert, upserted on `(organization_id, alert_id, version)`: an old dev DB's rule-based v1
 * of the fixture alert is rewritten in place (tickets reference the analysis id), later versions (live re-runs) of fixture alerts are removed so the pinned text stays the displayed one.
 */
const step: SeedStep = {
  name: 'analyses',
  async run({ ds, organizationId }) {
    const org = organizationId;
    const alerts = new Map(((await ds.query('SELECT id, fixture_key FROM `alerts` WHERE `organization_id` = ? AND `deleted_at` IS NULL AND `fixture_key` IS NOT NULL', [organizationId])) as { id: string; fixture_key: string }[]).map((a) => [a.fixture_key, a.id]));
    for (const x of buildAnalyses()) {
      const alertId = alerts.get(x.alertKey);
      if (!alertId) continue;
      const vals = [alertId, 1, x.causeCode, x.cause, x.confidence, JSON.stringify(x.evidence), x.explanation, x.evidenceSummary, JSON.stringify(x.recommendations),
        JSON.stringify(x.window), JSON.stringify(x.coverage), FIXTURE_ANALYZER, `${FIXTURE_ANALYZER}:${x.alertKey}`, 1, x.createdAt, x.createdAt];
      await ds.query(`INSERT INTO \`alert_analyses\` (\`organization_id\`, ${COLS.map((c) => `\`${c}\``).join(', ')}) VALUES (?${', ?'.repeat(COLS.length)})
        ON DUPLICATE KEY UPDATE ${COLS.filter((c) => c !== 'alert_id' && c !== 'version').map((c) => `\`${c}\` = VALUES(\`${c}\`)`).join(', ')}`, [organizationId, ...vals]);
    }
    // The API shows the HIGHEST version, so a live re-run (v2+) would hide the pinned text: fixture-owned alerts keep ONLY v1. Tickets that pointed at a dropped version move to v1.
    const ids = buildAnalyses().map((x) => alerts.get(x.alertKey)).filter((x): x is string => !!x); // only the twelve authored alerts
    if (ids.length) {
      const keep = '`organization_id` = ? AND `alert_id` IN (?) AND `version` > 1';
      await ds.query(`UPDATE \`tickets\` t JOIN \`alert_analyses\` x ON x.id = t.analysis_id AND x.organization_id = t.organization_id AND x.version > 1 JOIN \`alert_analyses\` v1 ON v1.organization_id = x.organization_id AND v1.alert_id = x.alert_id AND v1.version = 1
        SET t.analysis_id = v1.id WHERE t.organization_id = ? AND x.alert_id IN (?)`, [org, ids]);
      await ds.query(`DELETE FROM \`alert_analyses\` WHERE ${keep}`, [org, ids]);
    }
  },
};
export default step;
