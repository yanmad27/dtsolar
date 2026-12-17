import { MigrationInterface, QueryRunner } from "typeorm";

export class OtelTraceId1798200000000 implements MigrationInterface {
    name = 'OtelTraceId1798200000000'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "support_reports" ADD "otel_trace_id" character varying(32)`);
        await queryRunner.query(`ALTER TABLE "app_logs" ADD "otel_trace_id" character varying(32)`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "app_logs" DROP COLUMN "otel_trace_id"`);
        await queryRunner.query(`ALTER TABLE "support_reports" DROP COLUMN "otel_trace_id"`);
    }

}
