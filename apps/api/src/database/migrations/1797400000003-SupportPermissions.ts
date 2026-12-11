import { MigrationInterface, QueryRunner } from 'typeorm';
import { grantPermissions, revokePermissions } from './helpers/permissions';

/** `logs:read` (OWNER) and `support_reports:read` (OWNER, MANAGER) for existing orgs. Mirrors LogsPermission / SupportPermission in @dt/shared. */
export const SUPPORT_GRANTS = {
  OWNER: ['logs:read', 'support_reports:read'],
  MANAGER: ['support_reports:read'],
};

export class SupportPermissions1797400000003 implements MigrationInterface {
  name = 'SupportPermissions1797400000003';
  public up = (q: QueryRunner): Promise<void> => grantPermissions(q, SUPPORT_GRANTS);
  public down = (q: QueryRunner): Promise<void> => revokePermissions(q, SUPPORT_GRANTS);
}
