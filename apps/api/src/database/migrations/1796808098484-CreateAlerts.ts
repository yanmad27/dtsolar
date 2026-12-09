import { MigrationInterface, QueryRunner } from "typeorm";

export class CreateAlerts1796808098484 implements MigrationInterface {
    name = 'CreateAlerts1796808098484'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`CREATE TABLE \`alerts\` (\`id\` bigint UNSIGNED NOT NULL AUTO_INCREMENT, \`organization_id\` bigint UNSIGNED NOT NULL, \`created_by\` bigint UNSIGNED NULL, \`updated_by\` bigint UNSIGNED NULL, \`created_at\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6), \`updated_at\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6), \`deleted_at\` datetime(6) NULL, \`site_id\` bigint UNSIGNED NOT NULL, \`device_id\` bigint UNSIGNED NOT NULL, \`type\` varchar(30) NOT NULL, \`severity\` varchar(20) NOT NULL, \`status\` varchar(20) NOT NULL DEFAULT 'mo', \`title\` varchar(200) NOT NULL, \`description\` varchar(500) NOT NULL, \`window_date\` date NOT NULL, \`window_end\` datetime(3) NOT NULL, \`detected_at\` datetime(3) NOT NULL, \`last_detected_at\` datetime(3) NOT NULL, \`drop_pct\` decimal(6,2) NOT NULL, \`baseline_value\` decimal(14,3) NOT NULL, \`current_value\` decimal(14,3) NOT NULL, \`unit\` varchar(10) NOT NULL DEFAULT 'kWh', \`threshold_pct\` decimal(5,2) NOT NULL, \`expected_slots\` smallint UNSIGNED NOT NULL, \`current_slots\` smallint UNSIGNED NOT NULL, \`baseline_days\` smallint UNSIGNED NOT NULL, \`fixture_key\` varchar(60) NULL, \`seen_at\` datetime(3) NULL, \`seen_by\` bigint UNSIGNED NULL, \`simulated\` tinyint NOT NULL DEFAULT 1, INDEX \`idx_alerts_org_status_severity\` (\`organization_id\`, \`status\`, \`severity\`), INDEX \`idx_alerts_org_site_detected\` (\`organization_id\`, \`site_id\`, \`detected_at\`), INDEX \`idx_alerts_org_detected\` (\`organization_id\`, \`detected_at\`), UNIQUE INDEX \`uq_alerts_org_fixture\` (\`organization_id\`, \`fixture_key\`), UNIQUE INDEX \`uq_alerts_dedup\` (\`organization_id\`, \`site_id\`, \`device_id\`, \`type\`, \`window_date\`), PRIMARY KEY (\`id\`)) ENGINE=InnoDB`);
        await queryRunner.query(`CREATE TABLE \`alert_analyses\` (\`id\` bigint UNSIGNED NOT NULL AUTO_INCREMENT, \`organization_id\` bigint UNSIGNED NOT NULL, \`created_by\` bigint UNSIGNED NULL, \`updated_by\` bigint UNSIGNED NULL, \`created_at\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6), \`updated_at\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6), \`deleted_at\` datetime(6) NULL, \`alert_id\` bigint UNSIGNED NOT NULL, \`version\` int UNSIGNED NOT NULL, \`cause_code\` varchar(40) NOT NULL, \`cause\` varchar(200) NOT NULL, \`confidence\` decimal(4,3) NOT NULL, \`evidence\` json NOT NULL, \`explanation\` text NOT NULL, \`recommendations\` json NOT NULL, \`window\` json NOT NULL, \`coverage\` json NOT NULL, \`analyzer_version\` varchar(40) NOT NULL, \`simulated\` tinyint NOT NULL DEFAULT 1, INDEX \`idx_alert_analyses_org_alert\` (\`organization_id\`, \`alert_id\`), UNIQUE INDEX \`uq_alert_analyses_alert_version\` (\`organization_id\`, \`alert_id\`, \`version\`), PRIMARY KEY (\`id\`)) ENGINE=InnoDB`);
        await queryRunner.query(`ALTER TABLE \`alerts\` ADD CONSTRAINT \`FK_ba66a38e94abfda415d5a9df76b\` FOREIGN KEY (\`organization_id\`) REFERENCES \`organizations\`(\`id\`) ON DELETE RESTRICT ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE \`alert_analyses\` ADD CONSTRAINT \`FK_f114a5c1bdfaa81f314028f44ef\` FOREIGN KEY (\`organization_id\`) REFERENCES \`organizations\`(\`id\`) ON DELETE RESTRICT ON UPDATE NO ACTION`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE \`alert_analyses\` DROP FOREIGN KEY \`FK_f114a5c1bdfaa81f314028f44ef\``);
        await queryRunner.query(`ALTER TABLE \`alerts\` DROP FOREIGN KEY \`FK_ba66a38e94abfda415d5a9df76b\``);
        await queryRunner.query(`DROP INDEX \`uq_alert_analyses_alert_version\` ON \`alert_analyses\``);
        await queryRunner.query(`DROP INDEX \`idx_alert_analyses_org_alert\` ON \`alert_analyses\``);
        await queryRunner.query(`DROP TABLE \`alert_analyses\``);
        await queryRunner.query(`DROP INDEX \`uq_alerts_dedup\` ON \`alerts\``);
        await queryRunner.query(`DROP INDEX \`uq_alerts_org_fixture\` ON \`alerts\``);
        await queryRunner.query(`DROP INDEX \`idx_alerts_org_detected\` ON \`alerts\``);
        await queryRunner.query(`DROP INDEX \`idx_alerts_org_site_detected\` ON \`alerts\``);
        await queryRunner.query(`DROP INDEX \`idx_alerts_org_status_severity\` ON \`alerts\``);
        await queryRunner.query(`DROP TABLE \`alerts\``);
    }

}
