import { MigrationInterface, QueryRunner } from 'typeorm';

/** Additive: `site_stage_history` and `customer_activities`. No existing table or row is touched. */
export class CustomerJourney1797600000000 implements MigrationInterface {
  name = 'CustomerJourney1797600000000';
  public async up(q: QueryRunner): Promise<void> {
    const base = '`id` bigint UNSIGNED NOT NULL AUTO_INCREMENT, `organization_id` bigint UNSIGNED NOT NULL, `created_by` bigint UNSIGNED NULL, `updated_by` bigint UNSIGNED NULL, `created_at` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6), `updated_at` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6), `deleted_at` datetime(6) NULL';
    await q.query(`CREATE TABLE \`site_stage_history\` (${base}, \`site_id\` bigint UNSIGNED NOT NULL, \`from_stage\` varchar(20) NULL, \`to_stage\` varchar(20) NOT NULL, \`entered_at\` datetime(3) NOT NULL, \`note\` varchar(500) NULL, \`source\` varchar(10) NOT NULL DEFAULT 'manual', INDEX \`idx_stage_history_org_site_entered\` (\`organization_id\`, \`site_id\`, \`entered_at\`), PRIMARY KEY (\`id\`)) ENGINE=InnoDB`);
    await q.query('ALTER TABLE `site_stage_history` ADD CONSTRAINT `fk_stage_history_org` FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION');
    await q.query(`CREATE TABLE \`customer_activities\` (${base}, \`customer_id\` bigint UNSIGNED NOT NULL, \`site_id\` bigint UNSIGNED NULL, \`type\` varchar(20) NOT NULL, \`occurred_at\` datetime(3) NOT NULL, \`note\` text NULL, \`source\` varchar(10) NOT NULL DEFAULT 'manual', INDEX \`idx_customer_activities_org_customer_occurred\` (\`organization_id\`, \`customer_id\`, \`occurred_at\`), PRIMARY KEY (\`id\`)) ENGINE=InnoDB`);
    await q.query('ALTER TABLE `customer_activities` ADD CONSTRAINT `fk_customer_activities_org` FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION');
  }
  public async down(q: QueryRunner): Promise<void> {
    await q.query('ALTER TABLE `customer_activities` DROP FOREIGN KEY `fk_customer_activities_org`');
    await q.query('DROP TABLE `customer_activities`');
    await q.query('ALTER TABLE `site_stage_history` DROP FOREIGN KEY `fk_stage_history_org`');
    await q.query('DROP TABLE `site_stage_history`');
  }
}
