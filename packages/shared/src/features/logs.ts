import { definePermissions } from '../core/permissions';

/** Log trace contract. traceId == the request id (X-Request-Id). OWNER only by registry default. */
export const LogsPermission = definePermissions({ READ: 'logs:read' }, {});

export type LogLevel = 'error' | 'warn' | 'log';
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

/** Rules enforced by GET /logs. */
export const LOGS_DEFAULT_WINDOW_HOURS = 24;
export const LOGS_MAX_RANGE_DAYS = 14;
export const LOGS_MAX_LIMIT = 200;
export const LOGS_MAX_QUERY_LENGTH = 100;
