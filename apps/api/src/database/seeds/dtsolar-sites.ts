import type { DataSource } from 'typeorm';
import { Site } from '../entities/site.entity';
import { generateSite } from '../../modules/telemetry/telemetry.generator';
import { addDays, localDateOf } from '../../modules/telemetry/time';
import { keepSite, type DemoProfile } from './demo-profile';
import { NAMED_SITE_SLUGS } from './dtsolar-fixture';

/** long-an-1 reproduces the demo fixture drop (-18,7 %, INV-02); every other site uses the default scenario (-18 %). */
export const FIXTURE_DROP_PERCENT: Record<string, number> = { 'long-an-1': 18.7 };

/**
 * Simulated telemetry for the 11 NAMED DTSOLAR sites only (filler sites have none) (same generator as the worker/endpoint, org id from the seed
 * context). First run: full history (30 d samples, 365 d daily). Reruns only top up the last 2 local days: identical
 * values, unchanged row counts. Re-arm the drop scenario on another day with `POST /sites/:id/telemetry/simulate`.
 */
export async function seedDtsolarTelemetry(ds: DataSource, organizationId: string, now = new Date(), profile: DemoProfile = 'full'): Promise<void> {
  const sites = (await ds.getRepository(Site).find({ where: { organizationId, telemetrySource: 'simulated' }, select: { id: true, slug: true }, order: { id: 'ASC' } })).filter((s) => NAMED_SITE_SLUGS.includes(s.slug) && keepSite(profile, s.slug));
  for (const s of sites) {
    const done = Number((await ds.query('SELECT COUNT(*) AS n FROM telemetry_daily WHERE site_id = $1', [s.id]))[0].n) > 0;
    const fromDate = done ? addDays(localDateOf(now), -1) : undefined;
    const dropPercent = FIXTURE_DROP_PERCENT[s.slug];
    await generateSite(ds, organizationId, s.id, { now, fromDate }, { profile: 'output_drop', dropPercent });
  }
}
