import { MigrationInterface, QueryRunner } from 'typeorm';
import { grantPermissions, revokePermissions } from './helpers/permissions';

/** `sites:stage_write` (MANAGER) and `customers:activity_write` (MANAGER, TECHNICIAN) for existing orgs; OWNER gets both. Mirrors SiteStagePermission / CustomerActivityPermission in @dt/shared. */
export const CUSTOMER_JOURNEY_GRANTS = {
  OWNER: ['sites:stage_write', 'customers:activity_write'],
  MANAGER: ['sites:stage_write', 'customers:activity_write'],
  TECHNICIAN: ['customers:activity_write'],
};

export class CustomerJourneyPermissions1797600000001 implements MigrationInterface {
  name = 'CustomerJourneyPermissions1797600000001';
  public up = (q: QueryRunner): Promise<void> => grantPermissions(q, CUSTOMER_JOURNEY_GRANTS);
  public down = (q: QueryRunner): Promise<void> => revokePermissions(q, CUSTOMER_JOURNEY_GRANTS);
}
