import { HttpException, HttpStatus, Inject, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { createHash, randomBytes } from 'node:crypto';
import { trace } from '@opentelemetry/api';
import { DataSource } from 'typeorm';
import {
  type BugSummary, type ClientEvent, type LogEntryDto, type SupportReportDetailDto, type SupportReportDto, type SupportReportListResponse, type SupportReportStatus,
  SupportPermission, isOtelTraceId, redactString, redactValue,
} from '@dt/shared';
import { APP_ENV } from '../../../config/config.module';
import { githubConfigured, type AppEnv } from '../../../config/env';
import type { AuthUser } from '../../../common/decorators';
import { currentContext } from '../../../core/request-context';
import { isDecimalId } from '../../../core/validators';
import { SupportReport } from '../../../database/entities/support-report.entity';
import { User } from '../../../database/entities/user.entity';
import { logBuffer } from '../../logs/log-buffer';
import { LogQueryService } from '../../logs/log-query.service';
import { CreateSupportReportDto, sanitizeClientEvents } from './support-reports.dto';
import { SupportQueue } from './support.queue';

export const DUPLICATE_WINDOW_MS = 10 * 60_000;
export const REPORT_CAP_MESSAGE = 'Bạn đã gửi quá nhiều báo lỗi hôm nay, vui lòng thử lại vào ngày mai';
export const tokenFingerprint = (token: string): string => createHash('sha256').update(token).digest('hex').slice(0, 8);
export const utcDayStart = (now = new Date()): Date => new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));

export const toDto = (r: SupportReport): SupportReportDto => ({
  id: String(r.id), status: r.status, title: r.title, issueNumber: r.issueNumber, issueUrl: r.issueUrl,
  createdAt: new Date(r.createdAt).toISOString(), statusNote: r.statusNote,
});

function parseJson<T>(s: string | null, fallback: T): T {
  if (!s) return fallback;
  try { return JSON.parse(s) as T; } catch { return fallback; }
}
/** Trace id of the active span (the report request); null when observability is off (no-op tracer yields all zeros). */
const activeOtelTraceId = (): string | null => { const id = trace.getActiveSpan()?.spanContext().traceId; return isOtelTraceId(id) ? id : null; };
const parseSummary = (r: SupportReport): BugSummary | null => (r.summary as unknown as BugSummary | null) ?? null;

@Injectable()
export class SupportReportsService {
  private readonly log = new Logger(SupportReportsService.name);
  constructor(
    private readonly ds: DataSource,
    private readonly logs: LogQueryService,
    private readonly queue: SupportQueue,
    @Inject(APP_ENV) private readonly env: AppEnv,
  ) {}

  private get repo() { return this.ds.getRepository(SupportReport); }

  /** Returns the DTO and whether it is a pre-existing duplicate (controller answers 200 instead of 202). */
  async create(u: AuthUser, body: CreateSupportReportDto): Promise<{ dto: SupportReportDto; duplicate: boolean }> {
    const description = body.description.trim();
    if (description.length < 10) throw new HttpException('Mô tả quá ngắn', HttpStatus.BAD_REQUEST);
    const descHash = createHash('sha256').update(`${body.route}\n${description}`).digest('hex');
    const dup = await this.repo.createQueryBuilder('r')
      .where('r.organization_id = :o AND r.user_id = :u AND r.desc_hash = :h AND r.created_at >= :since', { o: u.organizationId, u: u.userId, h: descHash, since: new Date(Date.now() - DUPLICATE_WINDOW_MS) })
      .orderBy('r.id', 'DESC').getOne();
    if (dup) return { dto: toDto(dup), duplicate: true };

    const dayStart = utcDayStart();
    const [byUser, byOrg] = await Promise.all([
      this.repo.createQueryBuilder('r').where('r.organization_id = :o AND r.user_id = :u AND r.created_at >= :d', { o: u.organizationId, u: u.userId, d: dayStart }).getCount(),
      this.repo.createQueryBuilder('r').where('r.organization_id = :o AND r.created_at >= :d', { o: u.organizationId, d: dayStart }).getCount(),
    ]);
    if (byUser >= this.env.support.reportsPerUserDay || byOrg >= this.env.support.reportsPerOrgDay) throw new HttpException(REPORT_CAP_MESSAGE, HttpStatus.TOO_MANY_REQUESTS);

    // organizationId / userId from the JWT; sessionId + traceId from the request context (X-Session-Id / X-Request-Id), never the body.
    const ctx = currentContext();
    const sessionId = ctx?.sessionId ?? '';
    const clientEvents = body.includeDiagnostics ? sanitizeClientEvents(body.clientEvents) : [];
    const serverTrace = body.includeDiagnostics ? await this.gatherTrace(u, sessionId, clientEvents) : [];

    const clean = (s: string | undefined, n: number): string => redactString(s ?? '', { pii: true, maxLen: n * 2 }).slice(0, n);
    const row = this.repo.create({
      organizationId: u.organizationId, createdBy: u.userId, updatedBy: u.userId, userId: u.userId,
      title: clean(body.title?.trim() || description.replace(/\s+/g, ' '), body.title?.trim() ? 200 : 70),
      description: clean(description, 4000), route: clean(body.route, 255), userAgent: clean(body.userAgent, 255),
      viewport: body.viewport ? `${body.viewport.w}x${body.viewport.h}` : '',
      sessionId, traceId: ctx?.requestId ?? '', otelTraceId: activeOtelTraceId(), status: 'pending', statusNote: githubConfigured(this.env.support) ? null : 'Chờ cấu hình GitHub',
      issueNumber: null, issueUrl: null, summary: null,
      clientEvents: body.includeDiagnostics ? JSON.stringify(clientEvents) : null,
      serverTrace: body.includeDiagnostics ? JSON.stringify(serverTrace) : null,
      commentsPosted: 0, commentsTotal: 0, attempts: 0, attemptEpoch: 0, nextAttemptAt: null, tokenFp: null,
      markerNonce: randomBytes(8).toString('hex'), descHash, isDemo: u.isDemo,
    });
    const saved = await this.repo.save(row);
    if (githubConfigured(this.env.support)) await this.enqueue(saved);
    return { dto: toDto((await this.repo.findOneBy({ id: saved.id })) ?? saved), duplicate: false };
  }

  private async enqueue(r: SupportReport): Promise<void> {
    try {
      await this.queue.enqueueCreateIssue(r.organizationId, String(r.id), r.attemptEpoch);
      await this.repo.update({ id: r.id, status: 'pending' as SupportReportStatus }, { status: 'queued' });
    } catch (e) {
      // Redis down: the row stays pending and the sweeper (every 5 min) picks it up.
      this.log.warn(`could not enqueue support report ${r.id} (${(e as Error).name}); the sweeper will retry`);
    }
  }

  /** The reporter's own rows only (JWT org+user, sessionId from the request context, trace ids from the client's net events). */
  private async gatherTrace(u: AuthUser, sessionId: string, events: ClientEvent[]): Promise<LogEntryDto[]> {
    await logBuffer.flush().catch(() => undefined);
    const traceIds = [...new Set(events.flatMap((e) => (e.type === 'net' && e.traceId ? [e.traceId] : [])))];
    const rows = await this.logs.recentForUser({ orgId: u.organizationId, userId: u.userId, sessionId: sessionId || undefined, traceIds, sinceMinutes: this.env.support.traceWindowMin });
    return rows.map((r) => {
      const keep = r.level === 'error' || r.level === 'warn';
      return redactValue({ ...r, fields: keep ? r.fields : null, stack: keep ? r.stack : null }, { pii: true, maxString: 2000, maxKeys: 100, maxItems: 100 }) as LogEntryDto;
    });
  }

  /** Own reports only (organization AND creator); anything else is a 404. */
  async status(u: AuthUser, id: string): Promise<SupportReportDto> {
    const r = isDecimalId(id) ? await this.repo.findOneBy({ id, organizationId: u.organizationId, userId: u.userId }) : null;
    if (!r) throw new NotFoundException('Không tìm thấy báo cáo');
    return toDto(r);
  }

  /** Org-wide for holders of support_reports:read; otherwise only the caller's own report. Cross-tenant → 404. */
  async detail(u: AuthUser, id: string): Promise<SupportReportDetailDto> {
    const canReadAll = u.permissions.includes(SupportPermission.REPORTS_READ);
    const r = isDecimalId(id) ? await this.repo.findOneBy({ id, organizationId: u.organizationId, ...(canReadAll ? {} : { userId: u.userId }) }) : null;
    if (!r) throw new NotFoundException('Không tìm thấy báo cáo');
    const reporter = await this.ds.getRepository(User).findOne({ where: { id: r.userId, organizationId: u.organizationId }, select: { id: true, email: true } });
    return {
      ...toDto(r), description: r.description, route: r.route, summary: parseSummary(r),
      serverTrace: parseJson<LogEntryDto[]>(r.serverTrace, []), clientEvents: parseJson<ClientEvent[]>(r.clientEvents, []),
      reporter: { userId: String(r.userId), email: reporter?.email ?? '' },
    };
  }

  async list(u: AuthUser, cursor: string | undefined, limitRaw: number | undefined): Promise<SupportReportListResponse> {
    const limit = Math.min(Math.max(Math.trunc(limitRaw ?? 20) || 20, 1), 100);
    const qb = this.repo.createQueryBuilder('r').where('r.organization_id = :o', { o: u.organizationId });
    if (cursor) {
      if (!isDecimalId(cursor)) throw new HttpException('Con trỏ không hợp lệ', HttpStatus.BAD_REQUEST);
      qb.andWhere('r.id < :c', { c: cursor });
    }
    const rows = await qb.orderBy('r.id', 'DESC').take(limit + 1).getMany();
    const page = rows.slice(0, limit);
    return { items: page.map(toDto), nextCursor: rows.length > limit ? String(page[page.length - 1].id) : null };
  }
}
