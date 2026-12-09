import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Design 01 fields on `sites`: system type, inverter count, stored connection status, notes (500). Existing rows:
 * connection_status = 'da_ket_noi' when a connector vendor is set, else 'chua_ket_noi'; inverter_count = live inverter devices
 * (NULL when none); system_type stays NULL (unknown). Draft sites use the existing `status` column ('ban_nhap', varchar(20)).
 */
export class SiteProjectsAddModel1796812621956 implements MigrationInterface {
  name = 'SiteProjectsAddModel1796812621956';
  public async up(q: QueryRunner): Promise<void> {
    await q.query("ALTER TABLE `sites` ADD `system_type` VARCHAR(20) NULL, ADD `inverter_count` INT UNSIGNED NULL, ADD `connection_status` VARCHAR(20) NOT NULL DEFAULT 'chua_ket_noi', ADD `notes` VARCHAR(500) NULL");
    await q.query("UPDATE `sites` SET `connection_status` = 'da_ket_noi' WHERE `connector_vendor` IS NOT NULL");
    await q.query("UPDATE `sites` s SET s.`inverter_count` = (SELECT COUNT(*) FROM `devices` d WHERE d.`site_id` = s.`id` AND d.`type` = 'inverter' AND d.`deleted_at` IS NULL)");
    await q.query('UPDATE `sites` SET `inverter_count` = NULL WHERE `inverter_count` = 0');
  }
  public async down(q: QueryRunner): Promise<void> {
    await q.query("UPDATE `sites` SET `status` = 'dang_hoat_dong' WHERE `status` = 'ban_nhap'");
    await q.query('ALTER TABLE `sites` DROP COLUMN `notes`, DROP COLUMN `connection_status`, DROP COLUMN `inverter_count`, DROP COLUMN `system_type`');
  }
}
