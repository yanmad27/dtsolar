import { MigrationInterface, QueryRunner } from 'typeorm';

/** Persisted structured logs (log-trace). No FK on purpose: raw batched inserts, pre-auth lines have no organization. */
export class CreateAppLogs1797400000000 implements MigrationInterface {
  name = 'CreateAppLogs1797400000000';
  public async up(q: QueryRunner): Promise<void> {
    await q.query('CREATE TABLE `app_logs` (`id` bigint UNSIGNED NOT NULL AUTO_INCREMENT, `ts` datetime(3) NOT NULL, `level` varchar(5) NOT NULL, `source` varchar(6) NOT NULL, `context` varchar(80) NULL, `message` varchar(2000) NOT NULL, `trace_id` varchar(64) NULL, `session_id` varchar(64) NULL, `organization_id` bigint UNSIGNED NULL, `user_id` bigint UNSIGNED NULL, `method` varchar(8) NULL, `path` varchar(255) NULL, `status` smallint NULL, `duration_ms` int NULL, `job_name` varchar(80) NULL, `stack` text NULL, `fields` json NULL, INDEX `idx_app_logs_org_ts` (`organization_id`, `ts`), INDEX `idx_app_logs_trace` (`trace_id`), INDEX `idx_app_logs_org_session_ts` (`organization_id`, `session_id`, `ts`), INDEX `idx_app_logs_org_user_ts` (`organization_id`, `user_id`, `ts`), INDEX `idx_app_logs_session_ts` (`session_id`, `ts`), INDEX `idx_app_logs_ts` (`ts`), PRIMARY KEY (`id`)) ENGINE=InnoDB');
  }
  public async down(q: QueryRunner): Promise<void> {
    await q.query('DROP TABLE `app_logs`');
  }
}
