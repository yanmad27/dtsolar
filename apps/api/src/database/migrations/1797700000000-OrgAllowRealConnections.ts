import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Explicit per-org allowance for ONE real vendor connection inside a demo org (SolaX PoC). The flag is set here, in the schema history,
 * and only for the DTSOLAR demo tenant: never from an env value, never through the API.
 */
export class OrgAllowRealConnections1797700000000 implements MigrationInterface {
  name = 'OrgAllowRealConnections1797700000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query('ALTER TABLE `organizations` ADD `allow_real_connections` tinyint(1) NOT NULL DEFAULT 0');
    await q.query("UPDATE `organizations` SET `allow_real_connections` = 1 WHERE `code` = 'DTSOLAR' AND `is_demo` = 1");
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query('ALTER TABLE `organizations` DROP COLUMN `allow_real_connections`');
  }
}
