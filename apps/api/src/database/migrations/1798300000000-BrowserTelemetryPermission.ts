import { MigrationInterface, QueryRunner } from 'typeorm';
import { grantPermissions, revokePermissions } from './helpers/permissions';

const GRANTS = {
  OWNER: ['browser_telemetry.write'],
  MANAGER: ['browser_telemetry.write'],
  TECHNICIAN: ['browser_telemetry.write'],
  VIEWER: ['browser_telemetry.write'],
};

/** #403: every existing role may POST browser telemetry (new orgs get it from the registry). Idempotent. */
export class BrowserTelemetryPermission1798300000000 implements MigrationInterface {
  name = 'BrowserTelemetryPermission1798300000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await grantPermissions(queryRunner, GRANTS);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await revokePermissions(queryRunner, GRANTS);
  }
}
