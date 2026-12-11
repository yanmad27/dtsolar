import { MigrationInterface, QueryRunner } from 'typeorm';

/** Per-user onboarding state. Existing users of non-demo orgs are backfilled as 'skipped' so they never see the tour. */
export class CreateOnboardingProgress1797400000001 implements MigrationInterface {
  name = 'CreateOnboardingProgress1797400000001';
  public async up(q: QueryRunner): Promise<void> {
    await q.query('CREATE TABLE `onboarding_progress` (`id` bigint UNSIGNED NOT NULL AUTO_INCREMENT, `organization_id` bigint UNSIGNED NOT NULL, `created_by` bigint UNSIGNED NULL, `updated_by` bigint UNSIGNED NULL, `created_at` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6), `updated_at` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6), `deleted_at` datetime(6) NULL, `user_id` bigint UNSIGNED NOT NULL, `tour_status` varchar(12) NOT NULL DEFAULT \'pending\', `tour_step` smallint NOT NULL DEFAULT 0, `checklist_dismissed` tinyint(1) NOT NULL DEFAULT 0, `events` json NULL, `done_at` json NULL, UNIQUE INDEX `uq_onboarding_org_user` (`organization_id`, `user_id`), PRIMARY KEY (`id`)) ENGINE=InnoDB');
    await q.query('ALTER TABLE `onboarding_progress` ADD CONSTRAINT `fk_onboarding_progress_org` FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION');
    await q.query("INSERT INTO `onboarding_progress` (`organization_id`, `user_id`, `tour_status`) SELECT u.`organization_id`, u.`id`, 'skipped' FROM `users` u JOIN `organizations` o ON o.`id` = u.`organization_id` WHERE o.`is_demo` = 0 AND u.`deleted_at` IS NULL AND NOT EXISTS (SELECT 1 FROM `onboarding_progress` p WHERE p.`organization_id` = u.`organization_id` AND p.`user_id` = u.`id`)");
  }
  public async down(q: QueryRunner): Promise<void> {
    await q.query('ALTER TABLE `onboarding_progress` DROP FOREIGN KEY `fk_onboarding_progress_org`');
    await q.query('DROP TABLE `onboarding_progress`');
  }
}
