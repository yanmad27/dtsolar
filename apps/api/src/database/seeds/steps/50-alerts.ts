import type { SeedStep } from '../seed-step';
import { seedDtsolarAlerts } from '../dtsolar-alerts';

/** Detection runs on the org's own clock: telemetry of a `demo_now` org lives on 20/01/2025 (F4c), so a real-time `now` would see a stale window. */
const step: SeedStep = {
  name: 'alerts',
  async run({ ds, organizationId, now }) {
    const [org] = (await ds.query('SELECT demo_now FROM `organizations` WHERE `id` = ?', [organizationId])) as { demo_now: Date | null }[];
    await seedDtsolarAlerts(ds, organizationId, org?.demo_now ?? now);
  },
};
export default step;
