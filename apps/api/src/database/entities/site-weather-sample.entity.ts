import { Column, CreateDateColumn, Entity, Index, PrimaryColumn } from 'typeorm';

/** Simulated weather of a site every 15 min (`recorded_at` UTC). Irradiance is an instantaneous W/m² value. */
@Entity('site_weather_samples')
@Index('idx_weather_org_ts', ['organizationId', 'recordedAt'])
export class SiteWeatherSample {
  @Column({ type: 'bigint' }) organizationId: string;
  @PrimaryColumn({ type: 'bigint' }) siteId: string;
  @PrimaryColumn({ type: 'timestamptz', precision: 0 }) recordedAt: Date;
  @Column({ type: 'decimal', precision: 7, scale: 2 }) irradianceWm2: string;
  @Column({ type: 'decimal', precision: 5, scale: 2 }) ambientTempC: string;
  @Column({ type: 'decimal', precision: 5, scale: 2 }) humidityPct: string;
  @Column({ type: 'decimal', precision: 5, scale: 2 }) windMs: string;
  @Column({ type: 'decimal', precision: 5, scale: 2 }) cloudPct: string;
  @CreateDateColumn({ type: 'timestamptz' }) createdAt: Date;
}
