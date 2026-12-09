import { MigrationInterface, QueryRunner } from 'typeorm';
import { grantPermissions, revokePermissions } from './helpers/permissions';

/** Adds monitoring:* to every existing org's roles (idempotent). Mirrors ROLE_PERMISSIONS in @dt/shared. */
export const MONITORING_GRANTS = {
  OWNER: ['monitoring:read', 'monitoring:simulate'],
  MANAGER: ['monitoring:read', 'monitoring:simulate'],
  TECHNICIAN: ['monitoring:read'],
  VIEWER: ['monitoring:read'],
};

export class MonitoringPermissions1796800050002 implements MigrationInterface {
  name = 'MonitoringPermissions1796800050002';
  public up = (q: QueryRunner): Promise<void> => grantPermissions(q, MONITORING_GRANTS);
  public down = (q: QueryRunner): Promise<void> => revokePermissions(q, MONITORING_GRANTS);
}
