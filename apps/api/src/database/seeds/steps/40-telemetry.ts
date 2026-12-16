import type { DataSource } from 'typeorm';
import type { SeedStep } from '../seed-step';
import { Organization } from '../../entities/organization.entity';
import { NAMED_SITE_SLUGS } from '../dtsolar-fixture';
import { FIXTURE_DROP_PERCENT, seedDtsolarTelemetry } from '../dtsolar-sites';
import { generateSite } from '../../../modules/telemetry/telemetry.generator';
import { DEFAULT_DROP_PERCENT, SIM_EPOCH } from '../../../modules/telemetry/sim-model';
import { daysBetween, localDateOf, localDayStart, slotsOfDay, SLOTS_PER_DAY, sqlDateTime } from '../../../modules/telemetry/time';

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
    const sites = ((await ds.query('SELECT id, slug FROM `sites` WHERE `organization_id` = ? AND `deleted_at` IS NULL AND `telemetry_source` = \'simulated\'', [organizationId])) as { id: string; slug: string }[])
      .filter((s) => NAMED_SITE_SLUGS.includes(s.slug)).sort((a, b) => Number(a.id) - Number(b.id));
    for (const s of sites) {
      const dropPercent = FIXTURE_DROP_PERCENT[s.slug] ?? DEFAULT_DROP_PERCENT;
      if (await isStale(ds, organizationId, s.id, anchor, demoNow, dropPercent)) await purge(ds, organizationId, s.id, anchor, dropPercent);
      if (await isComplete(ds, s.id, anchor, demoNow)) continue;
      await purge(ds, organizationId, s.id, anchor, dropPercent); // partial history (a missing device/day/slot): rebuild the whole site, counters depend on it
      await generateSite(ds, organizationId, s.id, { now: demoNow }, { profile: 'output_drop', anchorDate: anchor, dropPercent });
    }
  },
};

/** Rows from another clock: anything after demo_now, or a drop scenario that is not the demo one. */
async function isStale(ds: DataSource, org: string, siteId: string, anchor: string, demoNow: Date, dropPercent: number): Promise<boolean> {
  const sim = (await ds.query('SELECT anchor_date, drop_percent, profile FROM `site_simulations` WHERE `organization_id` = ? AND `site_id` = ?', [org, siteId]))[0] as { anchor_date: Date | string | null; drop_percent: string; profile: string } | undefined;
  if (sim && (sim.profile !== 'output_drop' || ymd(sim.anchor_date) !== anchor || Number(sim.drop_percent) !== dropPercent)) return true;
  const [row] = (await ds.query(
    'SELECT (SELECT MAX(`day`) FROM `telemetry_daily` WHERE `site_id` = ?) AS d, (SELECT MAX(`recorded_at`) FROM `telemetry_samples` WHERE `site_id` = ?) AS s, (SELECT MAX(`recorded_at`) FROM `site_weather_samples` WHERE `site_id` = ?) AS w, (SELECT MAX(`day`) FROM `telemetry_device_daily` WHERE `site_id` = ?) AS dd',
    [siteId, siteId, siteId, siteId])) as { d: Date | string | null; s: Date | null; w: Date | null; dd: Date | string | null }[];
  const day = ymd(row.d);
  const ddDay = ymd(row.dd);
  return (!!ddDay && ddDay > anchor) || (!!day && day > anchor) || (!!row.s && row.s.getTime() > demoNow.getTime()) || (!!row.w && row.w.getTime() > demoNow.getTime());
}

async function purge(ds: DataSource, org: string, siteId: string, anchor: string, dropPercent: number): Promise<void> {
  await ds.transaction(async (m) => {
    for (const t of TABLES) await m.query(`DELETE FROM \`${t}\` WHERE \`organization_id\` = ? AND \`site_id\` = ?`, [org, siteId]);
    await m.query("UPDATE `site_simulations` SET `profile` = 'output_drop', `anchor_date` = ?, `drop_percent` = ?, `generation_status` = 'ready', `pending_from` = NULL WHERE `organization_id` = ? AND `site_id` = ?", [anchor, dropPercent, org, siteId]);
  });
}

/**
 * Full expected coverage on all four tables: every sample-producing device (inverter/meter) has every slot from SIM_EPOCH to the last
 * slot at or before demo_now, weather has the same slots, and site-daily / device-daily have every day (device-daily per inverter).
 */
async function isComplete(ds: DataSource, siteId: string, anchor: string, demoNow: Date): Promise<boolean> {
  const days = daysBetween(SIM_EPOCH, anchor) + 1;
  const lastSlots = slotsOfDay(anchor).filter((t) => t.getTime() <= demoNow.getTime()).length;
  const slots = (days - 1) * SLOTS_PER_DAY + lastSlots;
  const from = sqlDateTime(localDayStart(SIM_EPOCH));
  const to = sqlDateTime(demoNow);
  const devs = (await ds.query("SELECT id, type FROM `devices` WHERE `site_id` = ? AND `deleted_at` IS NULL AND `type` IN ('inverter', 'meter')", [siteId])) as { id: string; type: string }[];
  const count = async (sql: string, args: unknown[]) => Number(((await ds.query(sql, args)) as { n: string }[])[0].n);
  if ((await count('SELECT COUNT(*) AS n FROM `telemetry_daily` WHERE `site_id` = ? AND `day` BETWEEN ? AND ?', [siteId, SIM_EPOCH, anchor])) !== days) return false;
  // per ACTIVE inverter exactly `days` rows; rows of obsolete / soft-deleted devices do not count toward (or against) completeness
  const dd = (await ds.query('SELECT `device_id`, COUNT(*) AS n FROM `telemetry_device_daily` WHERE `site_id` = ? AND `day` BETWEEN ? AND ? GROUP BY `device_id`', [siteId, SIM_EPOCH, anchor])) as { device_id: string; n: string }[];
  const ddHave = new Map(dd.map((r) => [String(r.device_id), Number(r.n)]));
  if (!devs.filter((d) => d.type === 'inverter').every((d) => ddHave.get(String(d.id)) === days)) return false;
  if ((await count('SELECT COUNT(*) AS n FROM `site_weather_samples` WHERE `site_id` = ? AND `recorded_at` BETWEEN ? AND ?', [siteId, from, to])) !== slots) return false;
  const per = (await ds.query('SELECT `device_id`, COUNT(*) AS n FROM `telemetry_samples` WHERE `site_id` = ? AND `recorded_at` BETWEEN ? AND ? GROUP BY `device_id`', [siteId, from, to])) as { device_id: string; n: string }[];
  const have = new Map(per.map((r) => [String(r.device_id), Number(r.n)]));
  return devs.every((d) => have.get(String(d.id)) === slots);
}
export default step;
