import { MigrationInterface, QueryRunner } from "typeorm";

export class CreateSitesDevices1796800040991 implements MigrationInterface {
    name = 'CreateSitesDevices1796800040991'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`CREATE TABLE \`sites\` (\`id\` bigint UNSIGNED NOT NULL AUTO_INCREMENT, \`organization_id\` bigint UNSIGNED NOT NULL, \`created_by\` bigint UNSIGNED NULL, \`updated_by\` bigint UNSIGNED NULL, \`created_at\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6), \`updated_at\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6), \`deleted_at\` datetime(6) NULL, \`customer_id\` bigint UNSIGNED NOT NULL, \`name\` varchar(200) NOT NULL, \`slug\` varchar(100) NOT NULL, \`code\` varchar(30) NULL, \`address\` varchar(300) NULL, \`province\` varchar(100) NULL, \`latitude\` decimal(10,7) NULL, \`longitude\` decimal(10,7) NULL, \`capacity_kwp\` decimal(12,2) NOT NULL DEFAULT '0.00', \`commissioning_date\` date NULL, \`lifecycle_stage\` varchar(20) NOT NULL DEFAULT 'van_hanh', \`status\` varchar(20) NOT NULL DEFAULT 'dang_hoat_dong', \`connector_vendor\` varchar(30) NULL, \`connector_config\` json NULL, INDEX \`idx_sites_org_name\` (\`organization_id\`, \`name\`), INDEX \`idx_sites_org_province\` (\`organization_id\`, \`province\`), INDEX \`idx_sites_org_stage\` (\`organization_id\`, \`lifecycle_stage\`), INDEX \`idx_sites_org_status\` (\`organization_id\`, \`status\`), INDEX \`idx_sites_org_customer\` (\`organization_id\`, \`customer_id\`), UNIQUE INDEX \`uq_sites_org_code\` (\`organization_id\`, \`code\`), UNIQUE INDEX \`uq_sites_org_slug\` (\`organization_id\`, \`slug\`), PRIMARY KEY (\`id\`)) ENGINE=InnoDB`);
        await queryRunner.query(`CREATE TABLE \`devices\` (\`id\` bigint UNSIGNED NOT NULL AUTO_INCREMENT, \`organization_id\` bigint UNSIGNED NOT NULL, \`created_by\` bigint UNSIGNED NULL, \`updated_by\` bigint UNSIGNED NULL, \`created_at\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6), \`updated_at\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6), \`deleted_at\` datetime(6) NULL, \`site_id\` bigint UNSIGNED NOT NULL, \`type\` varchar(20) NOT NULL, \`vendor\` varchar(30) NOT NULL, \`model\` varchar(100) NULL, \`serial\` varchar(100) NOT NULL, \`rated_kw\` decimal(10,2) NULL, \`status\` varchar(20) NOT NULL DEFAULT 'online', INDEX \`idx_devices_org_vendor\` (\`organization_id\`, \`vendor\`), INDEX \`idx_devices_org_type\` (\`organization_id\`, \`type\`), INDEX \`idx_devices_org_site\` (\`organization_id\`, \`site_id\`), UNIQUE INDEX \`uq_devices_org_serial\` (\`organization_id\`, \`serial\`), PRIMARY KEY (\`id\`)) ENGINE=InnoDB`);
        await queryRunner.query(`ALTER TABLE \`organizations\` CHANGE \`is_demo\` \`is_demo\` tinyint(1) NOT NULL DEFAULT '0'`);
        await queryRunner.query(`ALTER TABLE \`users\` CHANGE \`is_active\` \`is_active\` tinyint(1) NOT NULL DEFAULT '1'`);
        await queryRunner.query(`ALTER TABLE \`sites\` ADD CONSTRAINT \`FK_b96b37d323d21068b5162941546\` FOREIGN KEY (\`organization_id\`) REFERENCES \`organizations\`(\`id\`) ON DELETE RESTRICT ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE \`devices\` ADD CONSTRAINT \`FK_3f8418d0a8ce1e08098d37c9b67\` FOREIGN KEY (\`organization_id\`) REFERENCES \`organizations\`(\`id\`) ON DELETE RESTRICT ON UPDATE NO ACTION`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE \`devices\` DROP FOREIGN KEY \`FK_3f8418d0a8ce1e08098d37c9b67\``);
        await queryRunner.query(`ALTER TABLE \`sites\` DROP FOREIGN KEY \`FK_b96b37d323d21068b5162941546\``);
        await queryRunner.query(`ALTER TABLE \`users\` CHANGE \`is_active\` \`is_active\` tinyint NOT NULL DEFAULT '1'`);
        await queryRunner.query(`ALTER TABLE \`organizations\` CHANGE \`is_demo\` \`is_demo\` tinyint NOT NULL DEFAULT '0'`);
        await queryRunner.query(`DROP INDEX \`uq_devices_org_serial\` ON \`devices\``);
        await queryRunner.query(`DROP INDEX \`idx_devices_org_site\` ON \`devices\``);
        await queryRunner.query(`DROP INDEX \`idx_devices_org_type\` ON \`devices\``);
        await queryRunner.query(`DROP INDEX \`idx_devices_org_vendor\` ON \`devices\``);
        await queryRunner.query(`DROP TABLE \`devices\``);
        await queryRunner.query(`DROP INDEX \`uq_sites_org_slug\` ON \`sites\``);
        await queryRunner.query(`DROP INDEX \`uq_sites_org_code\` ON \`sites\``);
        await queryRunner.query(`DROP INDEX \`idx_sites_org_customer\` ON \`sites\``);
        await queryRunner.query(`DROP INDEX \`idx_sites_org_status\` ON \`sites\``);
        await queryRunner.query(`DROP INDEX \`idx_sites_org_stage\` ON \`sites\``);
        await queryRunner.query(`DROP INDEX \`idx_sites_org_province\` ON \`sites\``);
        await queryRunner.query(`DROP INDEX \`idx_sites_org_name\` ON \`sites\``);
        await queryRunner.query(`DROP TABLE \`sites\``);
    }

}
