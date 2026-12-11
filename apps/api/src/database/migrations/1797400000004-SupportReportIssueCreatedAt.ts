import { MigrationInterface, QueryRunner } from 'typeorm';

/** When the GitHub issue was actually created: the daily GitHub caps count by it, not by the report's created_at. */
export class SupportReportIssueCreatedAt1797400000004 implements MigrationInterface {
  name = 'SupportReportIssueCreatedAt1797400000004';
  public async up(q: QueryRunner): Promise<void> {
    await q.query('ALTER TABLE `support_reports` ADD `issue_created_at` datetime(3) NULL, ADD INDEX `idx_support_reports_org_issue_created` (`organization_id`, `issue_created_at`)');
    await q.query('UPDATE `support_reports` SET `issue_created_at` = `updated_at` WHERE `issue_number` IS NOT NULL');
  }
  public async down(q: QueryRunner): Promise<void> {
    await q.query('ALTER TABLE `support_reports` DROP INDEX `idx_support_reports_org_issue_created`, DROP COLUMN `issue_created_at`');
  }
}
