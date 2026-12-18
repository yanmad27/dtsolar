import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * #411: per-org cap of real (native) connections and the demo seed profile. Both columns default to the old behaviour (cap 1, full mock set);
 * only the EXISTING production demo org DTSOLAR is moved to 'minimal'. The cap stays 1: an operator raises it with a one-row UPDATE right before filling the slots
 * (open slots would be POST-able through the public demo login, and the lock makes them unremovable). A fresh DB has no organization yet, so this UPDATE matches nothing there
 * and the seed (which never sets either column) keeps cap 1 / full.
 */
export class OrgFleetFlags1798400000000 implements MigrationInterface {
  name = 'OrgFleetFlags1798400000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "organizations" ADD "max_real_connections" integer NOT NULL DEFAULT 1`);
    await q.query(`ALTER TABLE "organizations" ADD "demo_profile" character varying(10) NOT NULL DEFAULT 'full'`);
    await q.query(`UPDATE "organizations" SET "demo_profile" = 'minimal' WHERE "code" = 'DTSOLAR' AND "is_demo" = true`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "organizations" DROP COLUMN "demo_profile"`);
    await q.query(`ALTER TABLE "organizations" DROP COLUMN "max_real_connections"`);
  }
}
