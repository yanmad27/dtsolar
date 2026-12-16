import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Off-switch for the SolaX OAuth sign-in in flagged demo orgs. Default 0 = off. Deliberately not set by any seed or demo reset:
 * an operator re-enables it with `UPDATE organizations SET solax_oauth_enabled = 1 WHERE code = 'DTSOLAR'`.
 */
export class OrgSolaxOauthEnabled1797800000000 implements MigrationInterface {
  name = 'OrgSolaxOauthEnabled1797800000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query('ALTER TABLE `organizations` ADD `solax_oauth_enabled` tinyint(1) NOT NULL DEFAULT 0');
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query('ALTER TABLE `organizations` DROP COLUMN `solax_oauth_enabled`');
  }
}
