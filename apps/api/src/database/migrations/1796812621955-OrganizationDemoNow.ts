import { MigrationInterface, QueryRunner } from 'typeorm';

/** `organizations.demo_now`: fixed per-org demo clock (UTC), null = real time. Existing orgs stay null. */
export class OrganizationDemoNow1796812621955 implements MigrationInterface {
  name = 'OrganizationDemoNow1796812621955';
  public async up(q: QueryRunner): Promise<void> { await q.query('ALTER TABLE `organizations` ADD `demo_now` DATETIME NULL DEFAULT NULL'); }
  public async down(q: QueryRunner): Promise<void> { await q.query('ALTER TABLE `organizations` DROP COLUMN `demo_now`'); }
}
