import { MigrationInterface, QueryRunner } from 'typeorm';

/** Per-user alert seen state for the notification bell. */
export class AlertSeenStates1797000000000 implements MigrationInterface {
  name = 'AlertSeenStates1797000000000';
  public async up(q: QueryRunner): Promise<void> {
    await q.query('CREATE TABLE `alert_seen_states` (`id` bigint UNSIGNED NOT NULL AUTO_INCREMENT, `organization_id` bigint UNSIGNED NOT NULL, `user_id` bigint UNSIGNED NOT NULL, `alert_id` bigint UNSIGNED NOT NULL, `seen_at` datetime(3) NOT NULL, `created_at` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6), UNIQUE INDEX `uq_alert_seen_user_alert` (`user_id`, `alert_id`), INDEX `idx_alert_seen_org_user` (`organization_id`, `user_id`), PRIMARY KEY (`id`)) ENGINE=InnoDB');
  }
  public async down(q: QueryRunner): Promise<void> {
    await q.query('DROP TABLE `alert_seen_states`');
  }
}
