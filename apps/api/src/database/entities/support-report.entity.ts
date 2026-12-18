import { Column, Entity, Index } from 'typeorm';
import type { SupportReportStatus } from '@dt/shared';
import { TenantEntity } from '../../core/tenant.entity';

/** A user bug report and the state of its GitHub issue. `clientEvents` / `serverTrace` are redacted JSON text. */
@Entity('support_reports')
@Index('idx_support_reports_org_created', ['organizationId', 'createdAt'])
@Index('idx_support_reports_status_next', ['status', 'nextAttemptAt'])
@Index('idx_support_reports_org_user_created', ['organizationId', 'userId', 'createdAt'])
@Index('idx_support_reports_issue_created', ['issueCreatedAt'])
@Index('idx_support_reports_org_issue_created', ['organizationId', 'issueCreatedAt'])
@Index('idx_support_reports_org_user_hash', ['organizationId', 'userId', 'descHash'])
export class SupportReport extends TenantEntity {
  @Column({ type: 'bigint' }) userId: string;
  @Column({ type: 'varchar', length: 200 }) title: string;
  @Column({ type: 'text' }) description: string;
  @Column({ type: 'varchar', length: 255 }) route: string;
  @Column({ type: 'varchar', length: 255, default: '' }) userAgent: string;
  @Column({ type: 'varchar', length: 20, default: '' }) viewport: string;
  @Column({ type: 'varchar', length: 64, default: '' }) sessionId: string;
  /** requestId of the POST that created the report. */
  @Column({ type: 'varchar', length: 64, default: '' }) traceId: string;
  /** OpenTelemetry trace id (32 hex) of the report request; null when observability was off. */
  @Column({ type: 'varchar', length: 32, nullable: true }) otelTraceId: string | null;
  @Column({ type: 'varchar', length: 10, default: 'pending' }) status: SupportReportStatus;
  @Column({ type: 'varchar', length: 255, nullable: true }) statusNote: string | null;
  @Column({ type: 'int', nullable: true }) issueNumber: number | null;
  /** When the GitHub issue was created/linked; the daily GitHub caps count by it. */
  @Column({ type: 'timestamptz', precision: 3, nullable: true }) issueCreatedAt: Date | null;
  /** BullMQ attempt cycles that were exhausted; the report fails on the 3rd. Reset when a token change re-enqueues it. */
  @Column({ type: 'smallint', default: 0 }) exhaustedCycles: number;
  @Column({ type: 'varchar', length: 255, nullable: true }) issueUrl: string | null;
  @Column({ type: 'jsonb', nullable: true }) summary: Record<string, unknown> | null;
  @Column({ type: 'text', nullable: true }) clientEvents: string | null;
  @Column({ type: 'text', nullable: true }) serverTrace: string | null;
  @Column({ type: 'smallint', default: 0 }) commentsPosted: number;
  @Column({ type: 'smallint', default: 0 }) commentsTotal: number;
  @Column({ type: 'int', default: 0 }) attempts: number;
  @Column({ type: 'int', default: 0 }) attemptEpoch: number;
  @Column({ type: 'timestamptz', precision: 3, nullable: true }) nextAttemptAt: Date | null;
  /** First 8 hex chars of sha256(token); never a token prefix. */
  @Column({ type: 'char', length: 8, nullable: true }) tokenFp: string | null;
  /** Random per report, never shown to the user; used to verify an issue marker is ours. */
  @Column({ type: 'char', length: 16 }) markerNonce: string;
  @Column({ type: 'char', length: 64 }) descHash: string;
  @Column({ type: 'boolean', default: false }) isDemo: boolean;
}
