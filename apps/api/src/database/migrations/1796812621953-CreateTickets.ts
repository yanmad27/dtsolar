import { MigrationInterface, QueryRunner } from "typeorm";

export class CreateTickets1796812621953 implements MigrationInterface {
    name = 'CreateTickets1796812621953'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`CREATE TABLE \`tickets\` (\`id\` bigint UNSIGNED NOT NULL AUTO_INCREMENT, \`organization_id\` bigint UNSIGNED NOT NULL, \`created_by\` bigint UNSIGNED NULL, \`updated_by\` bigint UNSIGNED NULL, \`created_at\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6), \`updated_at\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6), \`deleted_at\` datetime(6) NULL, \`code\` varchar(20) NOT NULL, \`site_id\` bigint UNSIGNED NOT NULL, \`alert_id\` bigint UNSIGNED NULL, \`open_alert_id\` bigint UNSIGNED NULL, \`analysis_id\` bigint UNSIGNED NULL, \`title\` varchar(200) NOT NULL, \`issue\` text NULL, \`priority\` varchar(20) NOT NULL DEFAULT 'trung_binh', \`status\` varchar(30) NOT NULL DEFAULT 'moi_tao', \`assignee_id\` bigint UNSIGNED NULL, \`due_date\` date NULL, \`notes\` text NULL, \`checklist\` json NULL, \`completed_at\` datetime(3) NULL, INDEX \`idx_tickets_org_created\` (\`organization_id\`, \`created_at\`), INDEX \`idx_tickets_org_site\` (\`organization_id\`, \`site_id\`), INDEX \`idx_tickets_org_assignee\` (\`organization_id\`, \`assignee_id\`, \`status\`), INDEX \`idx_tickets_org_status\` (\`organization_id\`, \`status\`), UNIQUE INDEX \`uq_tickets_org_open_alert\` (\`organization_id\`, \`open_alert_id\`), UNIQUE INDEX \`uq_tickets_org_code\` (\`organization_id\`, \`code\`), PRIMARY KEY (\`id\`)) ENGINE=InnoDB`);
        await queryRunner.query(`CREATE TABLE \`ticket_events\` (\`id\` bigint UNSIGNED NOT NULL AUTO_INCREMENT, \`organization_id\` bigint UNSIGNED NOT NULL, \`created_by\` bigint UNSIGNED NULL, \`updated_by\` bigint UNSIGNED NULL, \`created_at\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6), \`updated_at\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6), \`deleted_at\` datetime(6) NULL, \`ticket_id\` bigint UNSIGNED NOT NULL, \`type\` varchar(20) NOT NULL, \`from_status\` varchar(30) NULL, \`to_status\` varchar(30) NULL, \`assignee_id\` bigint UNSIGNED NULL, \`actor_id\` bigint UNSIGNED NULL, \`note\` varchar(500) NULL, INDEX \`idx_ticket_events_org_ticket\` (\`organization_id\`, \`ticket_id\`, \`created_at\`), PRIMARY KEY (\`id\`)) ENGINE=InnoDB`);
        await queryRunner.query(`ALTER TABLE \`tickets\` ADD CONSTRAINT \`FK_613ef43a793c628ad7b22981f33\` FOREIGN KEY (\`organization_id\`) REFERENCES \`organizations\`(\`id\`) ON DELETE RESTRICT ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE \`ticket_events\` ADD CONSTRAINT \`FK_9f8598b826f7f708813c45ac4d4\` FOREIGN KEY (\`organization_id\`) REFERENCES \`organizations\`(\`id\`) ON DELETE RESTRICT ON UPDATE NO ACTION`);
        // Per-organization, per-local-day counter behind `tickets.code` (atomic `LAST_INSERT_ID(last_value + 1)` upsert).
        await queryRunner.query(`CREATE TABLE \`ticket_sequences\` (\`organization_id\` bigint UNSIGNED NOT NULL, \`day\` char(6) NOT NULL, \`last_value\` int UNSIGNED NOT NULL, PRIMARY KEY (\`organization_id\`, \`day\`)) ENGINE=InnoDB`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE \`ticket_events\` DROP FOREIGN KEY \`FK_9f8598b826f7f708813c45ac4d4\``);
        await queryRunner.query(`ALTER TABLE \`tickets\` DROP FOREIGN KEY \`FK_613ef43a793c628ad7b22981f33\``);
        await queryRunner.query(`DROP INDEX \`idx_ticket_events_org_ticket\` ON \`ticket_events\``);
        await queryRunner.query(`DROP TABLE \`ticket_events\``);
        await queryRunner.query(`DROP INDEX \`uq_tickets_org_code\` ON \`tickets\``);
        await queryRunner.query(`DROP INDEX \`uq_tickets_org_open_alert\` ON \`tickets\``);
        await queryRunner.query(`DROP INDEX \`idx_tickets_org_status\` ON \`tickets\``);
        await queryRunner.query(`DROP INDEX \`idx_tickets_org_assignee\` ON \`tickets\``);
        await queryRunner.query(`DROP INDEX \`idx_tickets_org_site\` ON \`tickets\``);
        await queryRunner.query(`DROP INDEX \`idx_tickets_org_created\` ON \`tickets\``);
        await queryRunner.query(`DROP TABLE \`tickets\``);
        await queryRunner.query(`DROP TABLE \`ticket_sequences\``);
    }

}
