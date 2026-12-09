import type { SeedStep } from '../seed-step';
import { DEMO_NOW } from '../dtsolar-fixture';

/** DTSOLAR lives on 20/01/2025 12:45 VN. Set only while NULL: a re-run (or a hand-set value) is never moved. */
const step: SeedStep = {
  name: 'org-clock',
  async run({ ds, organizationId }) {
    await ds.query('UPDATE `organizations` SET `demo_now` = ? WHERE `id` = ? AND `demo_now` IS NULL', [DEMO_NOW, organizationId]);
  },
};
export default step;
