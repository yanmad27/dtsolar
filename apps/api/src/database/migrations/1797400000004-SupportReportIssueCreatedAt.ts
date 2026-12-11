import { MigrationInterface, QueryRunner } from 'typeorm';

/** issue_created_at: when the GitHub issue was created (daily GitHub caps count by it). exhausted_cycles: BullMQ attempt cycles that ran out (a report fails on the 3rd). */
export class SupportReportIssueCreatedAt1797400000004 implements MigrationInterface {
  name = 'SupportReportIssueCreatedAt1797400000004';
  public async up(q: QueryRunner): Promise<void> {
    await q.query('ALTER TABLE `support_reports` ADD `issue_created_at` datetime(3) NULL, ADD `exhausted_cycles` tinyint UNSIGNED NOT NULL DEFAULT 0, ADD INDEX `idx_support_reports_issue_created` (`issue_created_at`), ADD INDEX `idx_support_reports_org_issue_created` (`organization_id`, `issue_created_at`)');
    await q.query('UPDATE `support_reports` SET `issue_created_at` = `updated_at` WHERE `issue_number` IS NOT NULL');
  }
  public async down(q: QueryRunner): Promise<void> {
    await q.query('ALTER TABLE `support_reports` DROP INDEX `idx_support_reports_org_issue_created`, DROP INDEX `idx_support_reports_issue_created`, DROP COLUMN `exhausted_cycles`, DROP COLUMN `issue_created_at`');
  }
}
