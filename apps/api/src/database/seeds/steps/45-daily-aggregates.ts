import type { SeedStep } from '../seed-step';
import { LA1_PR_PCT, LA1_SAMPLE_AT, LA1_STATUS, LA1_SAMPLES, SUMMARY_SITE_SLUG } from '../dtsolar-summaries';

/**
 * Domain figures of Long An 1 that the plain simulation cannot hit (spec sections 4-5), written into the records themselves, only for
 * orgs with `demo_now`. Every statement is guarded so a no-op re-run touches no row:
 *  - PR 78,4 % on 20/01 and 77,1 % on 19/01: the day's irradiation is set to energy / (kWp x PR) and that day's weather irradiance samples
 *    are scaled by the same factor (energy, power samples and counters stay as simulated; PR is derived at read time from telemetry_daily).
 *  - the 05:30Z sample (and the 05:45Z = demo_now one, which the monitoring endpoints read as the latest) of INV-01..03 carries the exact V / A / °C of the design; INV-04..07 only the temperature (mean of the 7 = 52,6 °C).
 */
const step: SeedStep = {
  name: 'daily-aggregates',
  async run({ ds, organizationId }) {
    const [org] = (await ds.query('SELECT demo_now FROM organizations WHERE id = $1', [organizationId])) as { demo_now: Date | null }[];
    if (!org?.demo_now) return;
    const [site] = (await ds.query('SELECT id, capacity_kwp FROM sites WHERE organization_id = $1 AND telemetry_source = \'simulated\' AND slug = $2 AND deleted_at IS NULL', [organizationId, SUMMARY_SITE_SLUG])) as { id: string; capacity_kwp: string }[];
    if (!site) return;
    const kwp = Number(site.capacity_kwp);

    for (const [day, pr] of Object.entries(LA1_PR_PCT)) {
      const [d] = (await ds.query('SELECT energy_kwh, irradiation_kwh_m2 FROM telemetry_daily WHERE site_id = $1 AND day = $2', [site.id, day])) as { energy_kwh: string; irradiation_kwh_m2: string }[];
      if (!d) continue;
      const target = Math.round((Number(d.energy_kwh) / (kwp * (pr / 100))) * 1000) / 1000;
      const current = Number(d.irradiation_kwh_m2);
      if (current === target) continue;
      const factor = target / current;
      await ds.transaction(async (m) => {
        await m.query('UPDATE telemetry_daily SET irradiation_kwh_m2 = $1 WHERE site_id = $2 AND day = $3', [target.toFixed(3), site.id, day]);
        await m.query('UPDATE site_weather_samples SET irradiance_wm2 = ROUND((irradiance_wm2 * $1::numeric), 2) WHERE site_id = $2 AND recorded_at >= ($3::timestamp - INTERVAL \'7 hours\') AT TIME ZONE \'UTC\' AND recorded_at < ($3::timestamp - INTERVAL \'7 hours\' + INTERVAL \'1 day\') AT TIME ZONE \'UTC\'', [factor, site.id, day]);
      });
    }

    // Device health that drives the monitoring list ("Cảnh báo nhẹ" for INV-02): converge it, existing rows are otherwise insert-only (30-sites).
    for (const [suffix, status] of Object.entries(LA1_STATUS)) {
      await ds.query('UPDATE devices SET status = $1 WHERE site_id = $2 AND serial = $3 AND deleted_at IS NULL AND status <> $1', [status, site.id, `${SUMMARY_SITE_SLUG.toUpperCase()}-${suffix}`]);
    }

    const devices = (await ds.query('SELECT id, serial FROM devices WHERE site_id = $1 AND deleted_at IS NULL', [site.id])) as { id: string; serial: string }[];
    for (const [suffix, [v, a, t]] of Object.entries(LA1_SAMPLES)) {
      const dev = devices.find((x) => x.serial === `${SUMMARY_SITE_SLUG.toUpperCase()}-${suffix}`);
      if (!dev) continue;
      // $1 temperature, optional $2 voltage / $3 current; IS DISTINCT FROM keeps a no-op re-run from touching a row.
      const cols = [['temperature_c', t] as const, ...(v !== null ? [['voltage_v', v] as const] : []), ...(a !== null ? [['current_a', a] as const] : [])];
      const sets = cols.map(([c], i) => `${c} = $${i + 1}`).join(', ');
      const differs = cols.map(([c], i) => `${c} IS DISTINCT FROM $${i + 1}`).join(' OR ');
      const n = cols.length;
      await ds.query(`UPDATE telemetry_samples SET ${sets} WHERE device_id = $${n + 1} AND recorded_at IN (${LA1_SAMPLE_AT.map((_, i) => `$${n + 2 + i}`).join(', ')}) AND (${differs})`, [...cols.map(([, x]) => x), dev.id, ...LA1_SAMPLE_AT]);
    }
  },
};
export default step;
