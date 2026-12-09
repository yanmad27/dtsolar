import { MigrationInterface, QueryRunner } from "typeorm";

export class RefreshFamilies1796785077018 implements MigrationInterface {
    name = 'RefreshFamilies1796785077018'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`CREATE TABLE \`refresh_token_families\` (\`id\` bigint UNSIGNED NOT NULL AUTO_INCREMENT, \`organization_id\` bigint UNSIGNED NOT NULL, \`user_id\` bigint UNSIGNED NOT NULL, \`revoked_at\` datetime(3) NULL, \`created_at\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6), \`updated_at\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6), INDEX \`idx_rtf_org_user\` (\`organization_id\`, \`user_id\`), PRIMARY KEY (\`id\`)) ENGINE=InnoDB`);
        await queryRunner.query(`ALTER TABLE \`users\` CHANGE \`is_active\` \`is_active\` tinyint(1) NOT NULL DEFAULT '1'`);
        // Old uuid families cannot map to the new table: existing sessions are invalidated (users log in again).
        await queryRunner.query(`DELETE FROM \`refresh_tokens\``);
        await queryRunner.query(`DROP INDEX \`idx_refresh_family\` ON \`refresh_tokens\``);
        await queryRunner.query(`ALTER TABLE \`refresh_tokens\` DROP COLUMN \`family_id\``);
        await queryRunner.query(`ALTER TABLE \`refresh_tokens\` ADD \`family_id\` bigint UNSIGNED NOT NULL`);
        await queryRunner.query(`CREATE INDEX \`idx_refresh_family\` ON \`refresh_tokens\` (\`family_id\`)`);
        await queryRunner.query(`ALTER TABLE \`refresh_tokens\` ADD CONSTRAINT \`fk_refresh_family\` FOREIGN KEY (\`family_id\`) REFERENCES \`refresh_token_families\`(\`id\`) ON DELETE CASCADE`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE \`refresh_tokens\` DROP FOREIGN KEY \`fk_refresh_family\``);
        await queryRunner.query(`DELETE FROM \`refresh_tokens\``);
        await queryRunner.query(`DROP INDEX \`idx_refresh_family\` ON \`refresh_tokens\``);
        await queryRunner.query(`ALTER TABLE \`refresh_tokens\` DROP COLUMN \`family_id\``);
        await queryRunner.query(`ALTER TABLE \`refresh_tokens\` ADD \`family_id\` varchar(36) NOT NULL`);
        await queryRunner.query(`CREATE INDEX \`idx_refresh_family\` ON \`refresh_tokens\` (\`family_id\`)`);
        await queryRunner.query(`ALTER TABLE \`users\` CHANGE \`is_active\` \`is_active\` tinyint NOT NULL DEFAULT '1'`);
        await queryRunner.query(`DROP INDEX \`idx_rtf_org_user\` ON \`refresh_token_families\``);
        await queryRunner.query(`DROP TABLE \`refresh_token_families\``);
    }

}
