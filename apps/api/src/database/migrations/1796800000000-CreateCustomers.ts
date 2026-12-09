import { MigrationInterface, QueryRunner } from "typeorm";

export class CreateCustomers1796800000000 implements MigrationInterface {
    name = 'CreateCustomers1796800000000'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`CREATE TABLE \`customers\` (\`id\` bigint UNSIGNED NOT NULL AUTO_INCREMENT, \`organization_id\` bigint UNSIGNED NOT NULL, \`created_by\` bigint UNSIGNED NULL, \`updated_by\` bigint UNSIGNED NULL, \`created_at\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6), \`updated_at\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6), \`deleted_at\` datetime(6) NULL, \`code\` varchar(30) NOT NULL, \`name\` varchar(200) NOT NULL, \`type\` varchar(20) NOT NULL DEFAULT 'doanh_nghiep', \`status\` varchar(20) NOT NULL DEFAULT 'active', \`tax_code\` varchar(20) NULL, \`contact_name\` varchar(120) NULL, \`contact_title\` varchar(120) NULL, \`phone\` varchar(30) NULL, \`email\` varchar(200) NULL, \`address\` varchar(300) NULL, \`province\` varchar(100) NULL, \`notes\` text NULL, INDEX \`idx_customers_org_name\` (\`organization_id\`, \`name\`), INDEX \`idx_customers_org_province\` (\`organization_id\`, \`province\`), INDEX \`idx_customers_org_type\` (\`organization_id\`, \`type\`), INDEX \`idx_customers_org_status\` (\`organization_id\`, \`status\`), UNIQUE INDEX \`uq_customers_org_code\` (\`organization_id\`, \`code\`), PRIMARY KEY (\`id\`)) ENGINE=InnoDB`);
        await queryRunner.query(`ALTER TABLE \`customers\` ADD CONSTRAINT \`FK_d2fc0e42b07d01fafc3fbb2bee3\` FOREIGN KEY (\`organization_id\`) REFERENCES \`organizations\`(\`id\`) ON DELETE RESTRICT ON UPDATE NO ACTION`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE \`customers\` DROP FOREIGN KEY \`FK_d2fc0e42b07d01fafc3fbb2bee3\``);
        await queryRunner.query(`DROP INDEX \`uq_customers_org_code\` ON \`customers\``);
        await queryRunner.query(`DROP INDEX \`idx_customers_org_status\` ON \`customers\``);
        await queryRunner.query(`DROP INDEX \`idx_customers_org_type\` ON \`customers\``);
        await queryRunner.query(`DROP INDEX \`idx_customers_org_province\` ON \`customers\``);
        await queryRunner.query(`DROP INDEX \`idx_customers_org_name\` ON \`customers\``);
        await queryRunner.query(`DROP TABLE \`customers\``);
    }

}
