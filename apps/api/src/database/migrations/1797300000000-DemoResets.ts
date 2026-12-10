import { MigrationInterface, QueryRunner } from 'typeorm';

/** One row per consumed DEMO_RESET_TOKEN (sha256 only, never the token): makes the operator-triggered demo reset one-shot (#191). `status` committed -> done; `file_manifest` is the post-commit file cleanup list so an interrupted reset resumes. */
export class DemoResets1797300000000 implements MigrationInterface {
  name = 'DemoResets1797300000000';
  public async up(q: QueryRunner): Promise<void> {
    await q.query("CREATE TABLE `demo_resets` (`id` bigint UNSIGNED NOT NULL AUTO_INCREMENT, `token_hash` char(64) NOT NULL, `orgs` varchar(255) NOT NULL, `status` varchar(12) NOT NULL DEFAULT 'committed', `file_manifest` json NULL, `consumed_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3), `done_at` datetime(3) NULL, UNIQUE INDEX `uq_demo_resets_token` (`token_hash`), PRIMARY KEY (`id`)) ENGINE=InnoDB");
  }
  public async down(q: QueryRunner): Promise<void> {
    await q.query('DROP TABLE `demo_resets`');
  }
}
