import type { MigrationInterface, QueryRunner } from 'typeorm';
export class VendorIntegrations1797500000000 implements MigrationInterface {
  async up(q: QueryRunner): Promise<void> {
    await q.query("ALTER TABLE sites ADD telemetry_source varchar(12) NOT NULL DEFAULT 'simulated'");
    await q.query(`CREATE TABLE vendor_connections (
      id bigint UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY, organization_id bigint UNSIGNED NOT NULL,
      site_id bigint UNSIGNED NOT NULL, vendor varchar(32) NOT NULL, mode varchar(10) NOT NULL,
      external_plant_id varchar(120) NOT NULL, config json NOT NULL, encrypted_credentials text NULL,
      enabled tinyint NOT NULL DEFAULT 1, status varchar(12) NOT NULL DEFAULT 'pending', status_message varchar(255) NULL,
      last_attempt_at datetime(3) NULL, last_success_at datetime(3) NULL, last_sample_at datetime(3) NULL,
      locked_until datetime(3) NULL, lease_id varchar(36) NULL,
      created_by bigint UNSIGNED NULL, updated_by bigint UNSIGNED NULL,
      created_at datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6), updated_at datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6), deleted_at datetime(6) NULL,
      UNIQUE KEY uq_vendor_connection_org_site (organization_id, site_id), KEY idx_vendor_connection_poll (enabled, mode, last_attempt_at),
      CONSTRAINT fk_vendor_connection_org FOREIGN KEY (organization_id) REFERENCES organizations(id),
      CONSTRAINT fk_vendor_connection_site FOREIGN KEY (site_id) REFERENCES sites(id)
    ) ENGINE=InnoDB`);
    await q.query(`CREATE TABLE vendor_readings (
      id bigint UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY, organization_id bigint UNSIGNED NOT NULL,
      connection_id bigint UNSIGNED NOT NULL, site_id bigint UNSIGNED NOT NULL, device_id bigint UNSIGNED NOT NULL,
      recorded_at datetime NOT NULL, status varchar(10) NOT NULL, metrics json NOT NULL,
      created_at datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
      UNIQUE KEY uq_vendor_reading_device_time (connection_id, device_id, recorded_at),
      KEY idx_vendor_reading_org_site_time (organization_id, site_id, recorded_at),
      CONSTRAINT fk_vendor_reading_org FOREIGN KEY (organization_id) REFERENCES organizations(id),
      CONSTRAINT fk_vendor_reading_connection FOREIGN KEY (connection_id) REFERENCES vendor_connections(id),
      CONSTRAINT fk_vendor_reading_device FOREIGN KEY (device_id) REFERENCES devices(id),
      CONSTRAINT fk_vendor_reading_site FOREIGN KEY (site_id) REFERENCES sites(id)
    ) ENGINE=InnoDB`);
  }
  async down(q: QueryRunner): Promise<void> {
    await q.query('DROP TABLE vendor_readings');
    await q.query('DROP TABLE vendor_connections');
    await q.query('ALTER TABLE sites DROP COLUMN telemetry_source');
  }
}
