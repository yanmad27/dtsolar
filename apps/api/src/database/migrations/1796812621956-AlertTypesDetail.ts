import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * F1: per-type alert `detail` (JSON, null on old rows), site-level alerts (`device_id` nullable), the analysis narrative
 * `evidence_summary` (null on old rows) and `organizations.last_detection_at` (time of the org's last detection run).
 * Down removes the site-level alerts (and their analyses) first: they cannot satisfy NOT NULL.
 */
export class AlertTypesDetail1796812621956 implements MigrationInterface {
  name = 'AlertTypesDetail1796812621956';
  public async up(q: QueryRunner): Promise<void> {
    await q.query('ALTER TABLE `alerts` ADD `detail` json NULL, MODIFY `device_id` bigint UNSIGNED NULL');
    await q.query('ALTER TABLE `alert_analyses` ADD `evidence_summary` text NULL');
    await q.query('ALTER TABLE `organizations` ADD `last_detection_at` datetime(3) NULL DEFAULT NULL');
  }
  public async down(q: QueryRunner): Promise<void> {
    await q.query('ALTER TABLE `organizations` DROP COLUMN `last_detection_at`');
    await q.query('DELETE x FROM `alert_analyses` x JOIN `alerts` a ON a.`id` = x.`alert_id` AND a.`organization_id` = x.`organization_id` WHERE a.`device_id` IS NULL');
    await q.query('DELETE FROM `alerts` WHERE `device_id` IS NULL');
    await q.query('ALTER TABLE `alert_analyses` DROP COLUMN `evidence_summary`');
    await q.query('ALTER TABLE `alerts` MODIFY `device_id` bigint UNSIGNED NOT NULL, DROP COLUMN `detail`');
  }
}
