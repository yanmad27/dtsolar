import { MigrationInterface, QueryRunner } from 'typeorm';
import { grantPermissions, revokePermissions } from './helpers/permissions';

/** `reports:read` for existing orgs + the editable survey table. Mirrors ReportsPermission in @dt/shared. */
export const REPORTS_GRANTS = { OWNER: ['reports:read'], MANAGER: ['reports:read'], VIEWER: ['reports:read'] };

export class ImpactMetrics1797900000000 implements MigrationInterface {
  name = 'ImpactMetrics1797900000000';
  public async up(q: QueryRunner): Promise<void> {
    await q.query('CREATE TABLE `impact_survey_items` (`id` bigint UNSIGNED NOT NULL AUTO_INCREMENT, `organization_id` bigint UNSIGNED NOT NULL, `created_by` bigint UNSIGNED NULL, `updated_by` bigint UNSIGNED NULL, `created_at` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6), `updated_at` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6), `deleted_at` datetime(6) NULL, `item_key` varchar(60) NOT NULL, `label` varchar(200) NOT NULL, `value` decimal(14,2) NOT NULL, `unit` varchar(12) NOT NULL, `source` varchar(10) NOT NULL DEFAULT \'mock\', `sample_size` int NULL, `sort_order` smallint NOT NULL DEFAULT 0, UNIQUE INDEX `uq_impact_survey_org_key` (`organization_id`, `item_key`), PRIMARY KEY (`id`)) ENGINE=InnoDB');
    await q.query('ALTER TABLE `impact_survey_items` ADD CONSTRAINT `fk_impact_survey_org` FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION');
    await grantPermissions(q, REPORTS_GRANTS);
  }
  public async down(q: QueryRunner): Promise<void> {
    await revokePermissions(q, REPORTS_GRANTS);
    await q.query('ALTER TABLE `impact_survey_items` DROP FOREIGN KEY `fk_impact_survey_org`');
    await q.query('DROP TABLE `impact_survey_items`');
  }
}
