import { definePermissions } from '../core/permissions';

/** Log trace contract. traceId == the request id (X-Request-Id). OWNER only by registry default. */
export const LogsPermission = definePermissions({ READ: 'logs:read' }, {});

/** Every level core logging can emit; L1 decides which ones it persists. */
export type LogLevel = 'error' | 'warn' | 'log' | 'debug' | 'verbose';
export type LogSource = 'api' | 'worker';

export interface LogEntryDto {
  id: string;
  ts: string;
  level: LogLevel;
  source: LogSource;
  context: string | null;
  message: string;
  traceId: string | null;
  sessionId: string | null;
  userId: string | null;
  method: string | null;
  path: string | null;
  status: number | null;
  durationMs: number | null;
  jobName: string | null;
  stack: string | null;
  fields: Record<string, unknown> | null;
}
export interface LogListResponse { items: LogEntryDto[]; nextCursor: string | null }
export interface LogListQuery { traceId?: string; sessionId?: string; userId?: string; level?: LogLevel; from?: string; to?: string; q?: string; limit?: number; cursor?: string }

/** Column caps of `app_logs` (migration CreateAppLogs); the writer truncates to these, the columns are not widened. */
export const APP_LOG_LIMITS = {
  level: 8, source: 6, context: 80, message: 2000, traceId: 64, sessionId: 64, method: 8, path: 255, jobName: 80,
  /** `stack` is a TEXT column; capped by the writer. */
  stack: 4000,
  /** `fields` is JSON; the writer caps the serialized, redacted size in bytes. */
  fields: 4096,
} as const;

/** Rules enforced by GET /logs. */
export const LOGS_DEFAULT_WINDOW_HOURS = 24;
export const LOGS_MAX_RANGE_DAYS = 14;
export const LOGS_MAX_LIMIT = 200;
export const LOGS_MAX_QUERY_LENGTH = 100;
