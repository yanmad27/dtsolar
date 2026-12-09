import type { DataSource } from 'typeorm';
import type { AuthUser } from '../../common/decorators';
import { AppConfig } from '../../config/config.module';
import { readEnv } from '../../config/env';
import { AlertAnalysis } from '../entities/alert-analysis.entity';
import { Alert } from '../entities/alert.entity';
import { Device } from '../entities/device.entity';
import { Site } from '../entities/site.entity';
import { RuleBasedRootCauseAnalyzer } from '../../ai/rule-based-root-cause-analyzer';
import { AlertDetectionService } from '../../modules/alerts/alert-detection.service';
import { AlertEvidenceService } from '../../modules/alerts/alert-evidence.service';
import { AlertsService } from '../../modules/alerts/alerts.service';
import { Clock } from '../../modules/telemetry/telemetry.clock';

export const FIXTURE_ALERT_KEY = 'alert-la1-output-drop';
export const FIXTURE_SITE_SLUG = 'long-an-1';
export const FIXTURE_INVERTER_SERIAL = 'LONG-AN-1-INV-02';

/**
 * Idempotent. The demo alert is NOT hard-coded: it is detected from the seeded telemetry of `long-an-1` (INV-02, -18,7 %)
 * by the same service the API uses, then tagged with the stable `fixture_key`, and given analysis v1. Reruns find the key
 * and only add the analysis when it is missing. If the seeded drop window is stale (> 1 day old) nothing is raised: re-arm it
 * with `POST /sites/:id/telemetry/simulate`, then `POST /sites/:id/detect`.
 */
export async function seedDtsolarAlerts(ds: DataSource, organizationId: string, now = new Date()): Promise<void> {
  const clock = Object.assign(new Clock(), { now: () => now });
  const cfg = { alertDropThresholdPercent: readEnv().alertDropThresholdPercent } as AppConfig;
  const detection = new AlertDetectionService(ds, clock, cfg);
  const alerts = new AlertsService(ds.getRepository(Alert), ds, clock, new AlertEvidenceService(ds, detection), new RuleBasedRootCauseAnalyzer());
  const actor = { organizationId, userId: null as unknown as string } as AuthUser;

  let fixture = await ds.getRepository(Alert).findOne({ where: { organizationId, fixtureKey: FIXTURE_ALERT_KEY }, withDeleted: true });
  if (!fixture) {
    const site = await ds.getRepository(Site).findOne({ where: { organizationId, slug: FIXTURE_SITE_SLUG } });
    const device = site ? await ds.getRepository(Device).findOne({ where: { organizationId, siteId: site.id, serial: FIXTURE_INVERTER_SERIAL } }) : null;
    if (!site || !device) return;
    await detection.detectSite(actor, site.id);
    fixture = await ds.getRepository(Alert).findOne({ where: { organizationId, siteId: site.id, deviceId: device.id, type: 'output_drop', fixtureKey: null as never }, order: { windowDate: 'DESC' } });
    if (!fixture) { console.warn(`Seed: no output drop detected for ${FIXTURE_SITE_SLUG}; re-arm it with POST /sites/:id/telemetry/simulate`); return; }
    await ds.getRepository(Alert).update({ id: fixture.id, organizationId }, { fixtureKey: FIXTURE_ALERT_KEY });
  }
  if (!(await ds.getRepository(AlertAnalysis).count({ where: { organizationId, alertId: fixture.id } }))) await alerts.analyze(actor, fixture.id);
}
