import { MigrationInterface, QueryRunner } from "typeorm";

export class OrgIsDemo1796790000000 implements MigrationInterface {
    name = 'OrgIsDemo1796790000000'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE \`organizations\` ADD \`is_demo\` tinyint(1) NOT NULL DEFAULT 0`);
        // Orgs created by the seed before this column existed.
        await queryRunner.query(`UPDATE \`organizations\` SET \`is_demo\` = 1 WHERE \`code\` IN ('DTSOLAR', 'DEMO2')`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE \`organizations\` DROP COLUMN \`is_demo\``);
    }
}
