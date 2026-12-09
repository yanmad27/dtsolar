import { MigrationInterface, QueryRunner } from 'typeorm';

/** `customers.contact_salutation` (e.g. "Anh"); `contact_title` keeps the role ("Giám đốc kỹ thuật"). */
export class CustomerContactSalutation1796900000000 implements MigrationInterface {
  name = 'CustomerContactSalutation1796900000000';
  public async up(q: QueryRunner): Promise<void> { await q.query('ALTER TABLE `customers` ADD `contact_salutation` VARCHAR(30) NULL DEFAULT NULL AFTER `contact_name`'); }
  public async down(q: QueryRunner): Promise<void> { await q.query('ALTER TABLE `customers` DROP COLUMN `contact_salutation`'); }
}
