import type { SeedStep } from '../seed-step';
import { seedDtsolarTelemetry } from '../dtsolar-sites';

const step: SeedStep = { name: 'telemetry', run: ({ ds, organizationId, now }) => seedDtsolarTelemetry(ds, organizationId, now) };
export default step;
