import { MigrationInterface, QueryRunner } from 'typeorm';
import { grantPermissions, revokePermissions } from './helpers/permissions';

/** Adds sites:* / devices:* to every existing org's roles (idempotent). Mirrors ROLE_PERMISSIONS in @dt/shared. */
export const SITES_GRANTS = {
  OWNER: ['sites:read', 'sites:write', 'devices:read', 'devices:write'],
  MANAGER: ['sites:read', 'sites:write', 'devices:read', 'devices:write'],
  TECHNICIAN: ['sites:read', 'devices:read'],
  VIEWER: ['sites:read', 'devices:read'],
};

export class SitesPermissions1796800040992 implements MigrationInterface {
  name = 'SitesPermissions1796800040992';
  public up = (q: QueryRunner): Promise<void> => grantPermissions(q, SITES_GRANTS);
  public down = (q: QueryRunner): Promise<void> => revokePermissions(q, SITES_GRANTS);
}
