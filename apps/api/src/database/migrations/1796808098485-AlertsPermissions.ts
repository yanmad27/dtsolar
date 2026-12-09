import { MigrationInterface, QueryRunner } from 'typeorm';
import { grantPermissions, revokePermissions } from './helpers/permissions';

/** `alerts:write` (detect, mark seen) for existing orgs; `alerts:read|analyze` already exist. Mirrors AlertPermission in @dt/shared. */
export const ALERTS_GRANTS = {
  OWNER: ['alerts:write'],
  MANAGER: ['alerts:write'],
};

export class AlertsPermissions1796808098485 implements MigrationInterface {
  name = 'AlertsPermissions1796808098485';
  public up = (q: QueryRunner): Promise<void> => grantPermissions(q, ALERTS_GRANTS);
  public down = (q: QueryRunner): Promise<void> => revokePermissions(q, ALERTS_GRANTS);
}
