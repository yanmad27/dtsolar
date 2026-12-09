import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Design 01 fields on `sites`: system type, inverter count, stored connection status, notes (500). Existing rows:
 * connection_status = 'da_ket_noi' when a connector vendor is set, else 'chua_ket_noi'; inverter_count = live inverter devices
 * (NULL when none); system_type stays NULL (unknown). Draft sites use the existing `status` column ('ban_nhap', varchar(20)).
 */
export class SiteProjectsAddModel1796950000000 implements MigrationInterface {
  name = 'SiteProjectsAddModel1796950000000';
  public async up(q: QueryRunner): Promise<void> {
    await q.query("ALTER TABLE `sites` ADD `system_type` VARCHAR(20) NULL, ADD `inverter_count` INT UNSIGNED NULL, ADD `connection_status` VARCHAR(20) NOT NULL DEFAULT 'chua_ket_noi', ADD `notes` VARCHAR(500) NULL");
    await q.query("UPDATE `sites` SET `connection_status` = 'da_ket_noi' WHERE `connector_vendor` IS NOT NULL");
    await q.query("UPDATE `sites` s SET s.`inverter_count` = (SELECT COUNT(*) FROM `devices` d WHERE d.`site_id` = s.`id` AND d.`type` = 'inverter' AND d.`deleted_at` IS NULL)");
    await q.query('UPDATE `sites` SET `inverter_count` = NULL WHERE `inverter_count` = 0');
  }
  public async down(q: QueryRunner): Promise<void> {
    // Never promote drafts to live sites: refuse while live drafts exist (publish or delete them first).
    const [{ n }] = (await q.query("SELECT COUNT(*) AS n FROM `sites` WHERE `status` = 'ban_nhap' AND `deleted_at` IS NULL")) as { n: string }[];
    if (Number(n) > 0) throw new Error(`Cannot revert SiteProjectsAddModel: ${n} draft site(s) (status 'ban_nhap') exist; publish or delete them first`);
    await q.query("UPDATE `sites` SET `status` = 'dang_hoat_dong' WHERE `status` = 'ban_nhap'"); // only soft-deleted drafts remain: keep the old enum valid
    await q.query('ALTER TABLE `sites` DROP COLUMN `notes`, DROP COLUMN `connection_status`, DROP COLUMN `inverter_count`, DROP COLUMN `system_type`');
  }
}
