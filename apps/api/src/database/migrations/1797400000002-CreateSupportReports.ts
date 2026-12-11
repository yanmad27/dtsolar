import { MigrationInterface, QueryRunner } from 'typeorm';

/** Bug reports pushed to GitHub issues by the worker. */
export class CreateSupportReports1797400000002 implements MigrationInterface {
  name = 'CreateSupportReports1797400000002';
  public async up(q: QueryRunner): Promise<void> {
    await q.query('CREATE TABLE `support_reports` (`id` bigint UNSIGNED NOT NULL AUTO_INCREMENT, `organization_id` bigint UNSIGNED NOT NULL, `created_by` bigint UNSIGNED NULL, `updated_by` bigint UNSIGNED NULL, `created_at` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6), `updated_at` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6), `deleted_at` datetime(6) NULL, `user_id` bigint UNSIGNED NOT NULL, `title` varchar(200) NOT NULL, `description` text NOT NULL, `route` varchar(255) NOT NULL, `user_agent` varchar(255) NOT NULL DEFAULT \'\', `viewport` varchar(20) NOT NULL DEFAULT \'\', `session_id` varchar(64) NOT NULL DEFAULT \'\', `trace_id` varchar(64) NOT NULL DEFAULT \'\', `status` varchar(10) NOT NULL DEFAULT \'pending\', `status_note` varchar(255) NULL, `issue_number` int NULL, `issue_url` varchar(255) NULL, `summary` json NULL, `client_events` longtext NULL, `server_trace` longtext NULL, `comments_posted` smallint NOT NULL DEFAULT 0, `comments_total` smallint NOT NULL DEFAULT 0, `attempts` int NOT NULL DEFAULT 0, `attempt_epoch` int NOT NULL DEFAULT 0, `next_attempt_at` datetime(3) NULL, `token_fp` char(8) NULL, `marker_nonce` char(16) NOT NULL, `desc_hash` char(64) NOT NULL, `is_demo` tinyint(1) NOT NULL DEFAULT 0, INDEX `idx_support_reports_org_created` (`organization_id`, `created_at`), INDEX `idx_support_reports_status_next` (`status`, `next_attempt_at`), INDEX `idx_support_reports_org_user_created` (`organization_id`, `user_id`, `created_at`), INDEX `idx_support_reports_org_user_hash` (`organization_id`, `user_id`, `desc_hash`), PRIMARY KEY (`id`)) ENGINE=InnoDB');
    await q.query('ALTER TABLE `support_reports` ADD CONSTRAINT `fk_support_reports_org` FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION');
  }
  public async down(q: QueryRunner): Promise<void> {
    await q.query('ALTER TABLE `support_reports` DROP FOREIGN KEY `fk_support_reports_org`');
    await q.query('DROP TABLE `support_reports`');
  }
}
