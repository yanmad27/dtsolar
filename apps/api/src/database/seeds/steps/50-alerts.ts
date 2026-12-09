import type { SeedStep } from '../seed-step';
import { seedDtsolarAlerts } from '../dtsolar-alerts';

const step: SeedStep = { name: 'alerts', run: ({ ds, organizationId, now }) => seedDtsolarAlerts(ds, organizationId, now) };
export default step;
