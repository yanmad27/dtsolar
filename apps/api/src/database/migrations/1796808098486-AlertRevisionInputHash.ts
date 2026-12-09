import { MigrationInterface, QueryRunner } from 'typeorm';

/** Alerts remember the simulation revision they were measured under; analyses remember their input hash (dedup of re-runs). */
export class AlertRevisionInputHash1796808098486 implements MigrationInterface {
  name = 'AlertRevisionInputHash1796808098486';
  public async up(q: QueryRunner): Promise<void> {
    await q.query('ALTER TABLE `alerts` ADD `sim_revision` int NOT NULL DEFAULT -1');
    await q.query("ALTER TABLE `alert_analyses` ADD `input_hash` varchar(64) NOT NULL DEFAULT ''");
  }
  public async down(q: QueryRunner): Promise<void> {
    await q.query('ALTER TABLE `alert_analyses` DROP COLUMN `input_hash`');
    await q.query('ALTER TABLE `alerts` DROP COLUMN `sim_revision`');
  }
}
