import { MigrationInterface, QueryRunner } from 'typeorm';

/** Authored screen summaries for demo orgs (R2): one JSON value per (org, screen, metric, scope, range). */
export class DemoScreenSummaries1797200000000 implements MigrationInterface {
  name = 'DemoScreenSummaries1797200000000';
  public async up(q: QueryRunner): Promise<void> {
    await q.query("CREATE TABLE `demo_screen_summaries` (`id` bigint UNSIGNED NOT NULL AUTO_INCREMENT, `organization_id` bigint UNSIGNED NOT NULL, `screen` varchar(32) NOT NULL, `metric_key` varchar(64) NOT NULL, `scope_key` varchar(64) NOT NULL DEFAULT 'org', `range_key` varchar(16) NOT NULL, `value` json NOT NULL, `created_at` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6), `updated_at` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6), UNIQUE INDEX `uq_demo_summaries_key` (`organization_id`, `screen`, `metric_key`, `scope_key`, `range_key`), PRIMARY KEY (`id`)) ENGINE=InnoDB");
  }
  public async down(q: QueryRunner): Promise<void> {
    await q.query('DROP TABLE `demo_screen_summaries`');
  }
}
