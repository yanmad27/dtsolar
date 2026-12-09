import type { DataSource } from 'typeorm';
import type { SeedStep } from '../seed-step';
import { Organization } from '../../entities/organization.entity';
import { NAMED_SITE_SLUGS } from '../dtsolar-fixture';
import { FIXTURE_DROP_PERCENT, seedDtsolarTelemetry } from '../dtsolar-sites';
import { generateSite } from '../../../modules/telemetry/telemetry.generator';
import { DEFAULT_DROP_PERCENT, SIM_EPOCH } from '../../../modules/telemetry/sim-model';
import { daysBetween, localDateOf, slotsOfDay, sqlDateTime } from '../../../modules/telemetry/time';

const TABLES = ['telemetry_samples', 'site_weather_samples', 'telemetry_daily', 'telemetry_device_daily'] as const;
const ymd = (v: Date | string | null): string | null => (v ? (v instanceof Date ? v.toISOString() : String(v)).slice(0, 10) : null);

/**
 * Simulated telemetry for the 11 NAMED sites only. An org WITH `demo_now` (DTSOLAR) is generated ON that fixed clock
 * (01/01/2025 .. 20/01/2025 12:45 VN, drop scenario anchored on 20/01) and never touched again: nothing is ever stored after demo_now,
 * and once the full history exists a re-run skips the site entirely (no row is rewritten). A DB seeded earlier on the real clock
 * (rows after demo_now, or an anchor date that is not the demo day) is purged for the named sites and regenerated: converges.
 * An org without `demo_now` keeps the real-clock behaviour (`seedDtsolarTelemetry`).
 */
const step: SeedStep = {
  name: 'telemetry',
  async run({ ds, organizationId, now }) {
    const org = await ds.getRepository(Organization).findOneByOrFail({ id: organizationId });
    if (!org.demoNow) return seedDtsolarTelemetry(ds, organizationId, now);
    const demoNow = org.demoNow;
    const anchor = localDateOf(demoNow);
    const sites = ((await ds.query('SELECT id, slug FROM `sites` WHERE `organization_id` = ? AND `deleted_at` IS NULL', [organizationId])) as { id: string; slug: string }[])
      .filter((s) => NAMED_SITE_SLUGS.includes(s.slug)).sort((a, b) => Number(a.id) - Number(b.id));
    for (const s of sites) {
      const dropPercent = FIXTURE_DROP_PERCENT[s.slug] ?? DEFAULT_DROP_PERCENT;
      if (await isStale(ds, organizationId, s.id, anchor, demoNow, dropPercent)) await purge(ds, organizationId, s.id, anchor, dropPercent);
      if (await isComplete(ds, s.id, anchor, demoNow)) continue;
      await generateSite(ds, organizationId, s.id, { now: demoNow }, { profile: 'output_drop', anchorDate: anchor, dropPercent });
    }
  },
};

/** Rows from another clock: anything after demo_now, or a drop scenario that is not the demo one. */
async function isStale(ds: DataSource, org: string, siteId: string, anchor: string, demoNow: Date, dropPercent: number): Promise<boolean> {
  const sim = (await ds.query('SELECT anchor_date, drop_percent, profile FROM `site_simulations` WHERE `organization_id` = ? AND `site_id` = ?', [org, siteId]))[0] as { anchor_date: Date | string | null; drop_percent: string; profile: string } | undefined;
  if (sim && (sim.profile !== 'output_drop' || ymd(sim.anchor_date) !== anchor || Number(sim.drop_percent) !== dropPercent)) return true;
  const [row] = (await ds.query(
    'SELECT (SELECT MAX(`day`) FROM `telemetry_daily` WHERE `site_id` = ?) AS d, (SELECT MAX(`recorded_at`) FROM `telemetry_samples` WHERE `site_id` = ?) AS s, (SELECT MAX(`recorded_at`) FROM `site_weather_samples` WHERE `site_id` = ?) AS w',
    [siteId, siteId, siteId])) as { d: Date | string | null; s: Date | null; w: Date | null }[];
  const day = ymd(row.d);
  return (!!day && day > anchor) || (!!row.s && row.s.getTime() > demoNow.getTime()) || (!!row.w && row.w.getTime() > demoNow.getTime());
}

async function purge(ds: DataSource, org: string, siteId: string, anchor: string, dropPercent: number): Promise<void> {
  await ds.transaction(async (m) => {
    for (const t of TABLES) await m.query(`DELETE FROM \`${t}\` WHERE \`organization_id\` = ? AND \`site_id\` = ?`, [org, siteId]);
    await m.query("UPDATE `site_simulations` SET `profile` = 'output_drop', `anchor_date` = ?, `drop_percent` = ?, `generation_status` = 'ready', `pending_from` = NULL WHERE `organization_id` = ? AND `site_id` = ?", [anchor, dropPercent, org, siteId]);
  });
}

/** Full history exists: a daily row for every day SIM_EPOCH..anchor and a sample at the last slot at or before demo_now. */
async function isComplete(ds: DataSource, siteId: string, anchor: string, demoNow: Date): Promise<boolean> {
  const [row] = (await ds.query('SELECT COUNT(*) AS n FROM `telemetry_daily` WHERE `site_id` = ? AND `day` BETWEEN ? AND ?', [siteId, SIM_EPOCH, anchor])) as { n: string }[];
  if (Number(row.n) < daysBetween(SIM_EPOCH, anchor) + 1) return false;
  const lastSlot = slotsOfDay(anchor).filter((t) => t.getTime() <= demoNow.getTime()).pop();
  if (!lastSlot) return false;
  const [s] = (await ds.query('SELECT COUNT(*) AS n FROM `telemetry_samples` WHERE `site_id` = ? AND `recorded_at` = ?', [siteId, sqlDateTime(lastSlot)])) as { n: string }[];
  return Number(s.n) > 0;
}
export default step;
