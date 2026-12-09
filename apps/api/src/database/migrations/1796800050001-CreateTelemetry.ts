import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateTelemetry1796800050001 implements MigrationInterface {
  name = 'CreateTelemetry1796800050001';

  public async up(q: QueryRunner): Promise<void> {
    await q.query('CREATE TABLE `telemetry_samples` (`id` bigint UNSIGNED NOT NULL AUTO_INCREMENT, `organization_id` bigint UNSIGNED NOT NULL, `site_id` bigint UNSIGNED NOT NULL, `device_id` bigint UNSIGNED NOT NULL, `recorded_at` datetime NOT NULL, `power_kw` decimal(12,3) NOT NULL, `energy_interval_kwh` decimal(12,4) NOT NULL, `energy_total_kwh` decimal(16,3) NOT NULL, `voltage_v` decimal(8,2) NULL, `current_a` decimal(8,2) NULL, `temperature_c` decimal(6,2) NULL, `created_at` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6), INDEX `idx_telemetry_org_ts` (`organization_id`, `recorded_at`), INDEX `idx_telemetry_site_ts` (`site_id`, `recorded_at`), UNIQUE INDEX `uq_telemetry_device_ts` (`device_id`, `recorded_at`), PRIMARY KEY (`id`)) ENGINE=InnoDB');
    await q.query('CREATE TABLE `site_weather_samples` (`id` bigint UNSIGNED NOT NULL AUTO_INCREMENT, `organization_id` bigint UNSIGNED NOT NULL, `site_id` bigint UNSIGNED NOT NULL, `recorded_at` datetime NOT NULL, `irradiance_wm2` decimal(7,2) NOT NULL, `ambient_temp_c` decimal(5,2) NOT NULL, `humidity_pct` decimal(5,2) NOT NULL, `wind_ms` decimal(5,2) NOT NULL, `cloud_pct` decimal(5,2) NOT NULL, `created_at` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6), INDEX `idx_weather_org_ts` (`organization_id`, `recorded_at`), UNIQUE INDEX `uq_weather_site_ts` (`site_id`, `recorded_at`), PRIMARY KEY (`id`)) ENGINE=InnoDB');
    await q.query('CREATE TABLE `telemetry_daily` (`id` bigint UNSIGNED NOT NULL AUTO_INCREMENT, `organization_id` bigint UNSIGNED NOT NULL, `site_id` bigint UNSIGNED NOT NULL, `day` date NOT NULL, `energy_kwh` decimal(14,3) NOT NULL, `peak_power_kw` decimal(12,3) NOT NULL, `irradiation_kwh_m2` decimal(8,3) NOT NULL, `created_at` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6), `updated_at` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6), INDEX `idx_telemetry_daily_org_day` (`organization_id`, `day`), UNIQUE INDEX `uq_telemetry_daily_site_day` (`site_id`, `day`), PRIMARY KEY (`id`)) ENGINE=InnoDB');
    await q.query('CREATE TABLE `telemetry_device_daily` (`id` bigint UNSIGNED NOT NULL AUTO_INCREMENT, `organization_id` bigint UNSIGNED NOT NULL, `site_id` bigint UNSIGNED NOT NULL, `device_id` bigint UNSIGNED NOT NULL, `day` date NOT NULL, `energy_kwh` decimal(14,3) NOT NULL, `created_at` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6), `updated_at` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6), INDEX `idx_device_daily_org_day` (`organization_id`, `day`), INDEX `idx_device_daily_site_day` (`site_id`, `day`), UNIQUE INDEX `uq_device_daily_device_day` (`device_id`, `day`), PRIMARY KEY (`id`)) ENGINE=InnoDB');
    await q.query("CREATE TABLE `site_simulations` (`id` bigint UNSIGNED NOT NULL AUTO_INCREMENT, `organization_id` bigint UNSIGNED NOT NULL, `created_by` bigint UNSIGNED NULL, `updated_by` bigint UNSIGNED NULL, `created_at` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6), `updated_at` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6), `deleted_at` datetime(6) NULL, `site_id` bigint UNSIGNED NOT NULL, `profile` varchar(20) NOT NULL DEFAULT 'output_drop', `anchor_date` date NULL, `drop_percent` decimal(5,2) NOT NULL DEFAULT '18.00', `last_simulate_at` datetime(3) NULL, `generation_status` varchar(10) NOT NULL DEFAULT 'ready', `pending_from` date NULL, `revision` int NOT NULL DEFAULT '0', INDEX `idx_site_simulations_org` (`organization_id`), UNIQUE INDEX `uq_site_simulations_site` (`site_id`), PRIMARY KEY (`id`)) ENGINE=InnoDB");
    await q.query('ALTER TABLE `site_simulations` ADD CONSTRAINT `FK_7e0ae4d00e841eb5d175685089d` FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION');
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query('ALTER TABLE `site_simulations` DROP FOREIGN KEY `FK_7e0ae4d00e841eb5d175685089d`');
    await q.query('DROP TABLE `site_simulations`');
    await q.query('DROP TABLE `telemetry_device_daily`');
    await q.query('DROP TABLE `telemetry_daily`');
    await q.query('DROP TABLE `site_weather_samples`');
    await q.query('DROP TABLE `telemetry_samples`');
  }
}
