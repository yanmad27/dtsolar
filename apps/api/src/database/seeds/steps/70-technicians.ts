import * as bcrypt from 'bcryptjs';
import { RoleCode } from '@dt/shared';
import type { SeedStep } from '../seed-step';
import { vn } from '../dtsolar-fixture';
import { TECHNICIANS } from '../dtsolar-tickets';

// Same demo password as the other seeded users (documented in docs/api-contract.md, not a secret). Seed only.
const DEMO_PASSWORD = 'demo123';

/** The 6 DTSOLAR technicians of design 05 (spec 7.1), keyed by email. Existing users (incl. soft-deleted / edited ones) are never touched; the password is hashed only when someone is missing. */
const step: SeedStep = {
  name: 'technicians',
  async run({ ds, organizationId }) {
    const have = new Set(((await ds.query('SELECT email FROM `users` WHERE `organization_id` = ?', [organizationId])) as { email: string }[]).map((u) => u.email));
    const missing = TECHNICIANS.filter((t) => !have.has(t.email));
    if (!missing.length) return;
    const [role] = (await ds.query('SELECT id FROM `roles` WHERE `organization_id` = ? AND `code` = ? AND `deleted_at` IS NULL', [organizationId, RoleCode.TECHNICIAN])) as { id: string }[];
    if (!role) throw new Error('Seed: TECHNICIAN role missing for DTSOLAR');
    const hash = await bcrypt.hash(DEMO_PASSWORD, 10);
    const at = vn(2025, 1, 2, 9, 0);
    for (const t of missing) {
      await ds.query('INSERT INTO `users` (`organization_id`, `email`, `password_hash`, `full_name`, `role_id`, `is_active`, `created_at`, `updated_at`) VALUES (?, ?, ?, ?, ?, 1, ?, ?)',
        [organizationId, t.email, hash, t.fullName, role.id, at, at]);
    }
  },
};
export default step;
