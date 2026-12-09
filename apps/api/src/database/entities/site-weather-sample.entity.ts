import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

/** Simulated weather of a site every 15 min (`recorded_at` UTC). Irradiance is an instantaneous W/m² value. */
@Entity('site_weather_samples')
@Index('uq_weather_site_ts', ['siteId', 'recordedAt'], { unique: true })
@Index('idx_weather_org_ts', ['organizationId', 'recordedAt'])
export class SiteWeatherSample {
  @PrimaryGeneratedColumn({ type: 'bigint', unsigned: true }) id: string;
  @Column({ type: 'bigint', unsigned: true }) organizationId: string;
  @Column({ type: 'bigint', unsigned: true }) siteId: string;
  @Column({ type: 'datetime', precision: 0 }) recordedAt: Date;
  @Column({ type: 'decimal', precision: 7, scale: 2 }) irradianceWm2: string;
  @Column({ type: 'decimal', precision: 5, scale: 2 }) ambientTempC: string;
  @Column({ type: 'decimal', precision: 5, scale: 2 }) humidityPct: string;
  @Column({ type: 'decimal', precision: 5, scale: 2 }) windMs: string;
  @Column({ type: 'decimal', precision: 5, scale: 2 }) cloudPct: string;
  @CreateDateColumn() createdAt: Date;
}
