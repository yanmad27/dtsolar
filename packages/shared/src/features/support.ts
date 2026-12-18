import { definePermissions } from '../core/permissions';
import type { LogEntryDto } from './logs';

/** Support chat + bug reports. Chat, create-report and own-report status are @AuthOnly; only the read permission is registered. */
export const SupportPermission = definePermissions(
  { REPORTS_READ: 'support_reports:read' },
  { MANAGER: ['support_reports:read'] },
);

export type ChatRole = 'user' | 'assistant';
export const SUPPORT_CHAT_MAX_MESSAGES = 10;
export const SUPPORT_CHAT_MAX_CHARS = 2000;
export interface SupportChatRequest { messages: { role: ChatRole; content: string }[]; route?: string }
export interface SupportChatResponse { reply: string; mode: 'ai' | 'canned'; suggestReport: boolean }

export type ClientEvent =
  | { t: number; type: 'console'; level: 'error' | 'warn'; msg: string }
  | { t: number; type: 'error' | 'rejection'; msg: string; stack?: string }
  | { t: number; type: 'net'; method: string; path: string; status: number; ms: number; traceId?: string; /** W3C trace id (32 hex) of the request, when the browser sent a traceparent. */ otelTraceId?: string; error?: string }
  | { t: number; type: 'route'; path: string }
  | { t: number; type: 'click'; target: string }
  | { t: number; type: 'mouse'; x: number; y: number; moves: number };

export const SUPPORT_REPORT_DESCRIPTION_MIN = 10;
export const SUPPORT_REPORT_DESCRIPTION_MAX = 4000;
export const SUPPORT_REPORT_MAX_CLIENT_EVENTS = 400;
/** Body limit of POST /support/reports (the default parser limit is far lower). */
export const SUPPORT_REPORT_BODY_LIMIT = '512kb';

export interface CreateSupportReportRequest {
  description: string;
  title?: string;
  route: string;
  includeDiagnostics: boolean;
  clientEvents?: ClientEvent[];
  sessionId?: string;
  userAgent?: string;
  viewport?: { w: number; h: number };
}

export type SupportReportStatus = 'pending' | 'queued' | 'creating' | 'created' | 'failed';
export interface SupportReportDto { id: string; status: SupportReportStatus; title: string; issueNumber: number | null; issueUrl: string | null; createdAt: string; statusNote: string | null }
export interface BugSummary { title: string; steps: string[]; expected: string; actual: string; suspectedArea: string; severity: 'cao' | 'trung_binh' | 'thap'; source: 'ai' | 'template' }
export interface SupportReportDetailDto extends SupportReportDto {
  description: string;
  route: string;
  summary: BugSummary | null;
  serverTrace: LogEntryDto[];
  clientEvents: ClientEvent[];
  reporter: { userId: string; email: string };
}
export interface SupportReportListResponse { items: SupportReportDto[]; nextCursor: string | null }
