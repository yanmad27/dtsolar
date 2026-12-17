import { Column, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

/** Persisted structured log line. Not a TenantEntity: no FK, raw batched inserts, organization_id is null for pre-auth lines. */
@Entity('app_logs')
@Index('idx_app_logs_org_ts', ['organizationId', 'ts'])
@Index('idx_app_logs_trace', ['traceId'])
@Index('idx_app_logs_org_session_ts', ['organizationId', 'sessionId', 'ts'])
@Index('idx_app_logs_org_user_ts', ['organizationId', 'userId', 'ts'])
@Index('idx_app_logs_session_ts', ['sessionId', 'ts'])
@Index('idx_app_logs_ts', ['ts'])
export class AppLog {
  @PrimaryGeneratedColumn('identity', { type: 'bigint', generatedIdentity: 'BY DEFAULT' }) id: string;
  @Column({ type: 'timestamptz', precision: 3 }) ts: Date;
  @Column({ type: 'varchar', length: 8 }) level: string;
  @Column({ type: 'varchar', length: 6 }) source: string;
  @Column({ type: 'varchar', length: 80, nullable: true }) context: string | null;
  @Column({ type: 'varchar', length: 2000 }) message: string;
  @Column({ type: 'varchar', length: 64, nullable: true }) traceId: string | null;
  /** OpenTelemetry trace id (32 hex); `traceId` above stays the request id. */
  @Column({ type: 'varchar', length: 32, nullable: true }) otelTraceId: string | null;
  @Column({ type: 'varchar', length: 64, nullable: true }) sessionId: string | null;
  @Column({ type: 'bigint', nullable: true }) organizationId: string | null;
  @Column({ type: 'bigint', nullable: true }) userId: string | null;
  @Column({ type: 'varchar', length: 8, nullable: true }) method: string | null;
  @Column({ type: 'varchar', length: 255, nullable: true }) path: string | null;
  @Column({ type: 'smallint', nullable: true }) status: number | null;
  @Column({ type: 'int', nullable: true }) durationMs: number | null;
  @Column({ type: 'varchar', length: 80, nullable: true }) jobName: string | null;
  @Column({ type: 'text', nullable: true }) stack: string | null;
  @Column({ type: 'jsonb', nullable: true }) fields: Record<string, unknown> | null;
}
