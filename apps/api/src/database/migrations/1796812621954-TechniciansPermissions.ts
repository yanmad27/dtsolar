import { MigrationInterface, QueryRunner } from 'typeorm';
import { grantPermissions, revokePermissions } from './helpers/permissions';

/** `technicians:write` (create tenant-local technicians) for existing orgs. `tickets:read|write` are legacy base grants. Mirrors TechnicianPermission in @dt/shared. */
export const TECHNICIANS_GRANTS = {
  OWNER: ['technicians:write'],
  MANAGER: ['technicians:write'],
};

export class TechniciansPermissions1796812621954 implements MigrationInterface {
  name = 'TechniciansPermissions1796812621954';
  public up = (q: QueryRunner): Promise<void> => grantPermissions(q, TECHNICIANS_GRANTS);
  public down = (q: QueryRunner): Promise<void> => revokePermissions(q, TECHNICIANS_GRANTS);
}
