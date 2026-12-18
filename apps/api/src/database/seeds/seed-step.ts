import type { DataSource } from 'typeorm';
import type { DemoProfile } from './demo-profile';

export interface SeedContext {
  ds: DataSource;
  /** DTSOLAR organization id (users/roles/orgs are already seeded when steps run). */
  organizationId: string;
  /** Real time of the run. DTSOLAR's own clock is `organizations.demo_now` (20/01/2025 12:45 VN); telemetry (step 40) is generated on it, so steps read the org clock, not `now`. */
  now: Date;
  /** `organizations.demo_profile` of the DTSOLAR org: 'minimal' steps produce only the long-an-1 / KH-0009 set (see demo-profile.ts). */
  profile: DemoProfile;
}

/**
 * One idempotent seed step. Drop a file `steps/<NN>-<name>.ts` that `export default`s a SeedStep: the runner loads every
 * such file in filename order, so a new step never edits the runner. Convention: 10 org clock, 20 customers, 30 sites/devices,
 * 40 telemetry, 50 alerts; F4c (aggregates, demo_screen_summaries) and F4d (alerts, analyses, tickets) pick the next free numbers.
 */
export interface SeedStep {
  name: string;
  run(ctx: SeedContext): Promise<void>;
}
