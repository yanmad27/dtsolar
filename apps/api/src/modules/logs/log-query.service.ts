import { BadRequestException, Injectable } from '@nestjs/common';
import { DataSource, type SelectQueryBuilder } from 'typeorm';
import {
  LOGS_DEFAULT_WINDOW_HOURS, LOGS_MAX_LIMIT, LOGS_MAX_QUERY_LENGTH, LOGS_MAX_RANGE_DAYS,
  type LogEntryDto, type LogLevel, type LogListQuery, type LogListResponse, type LogSource,
} from '@dt/shared';
import { isDecimalId } from '../../core/validators';
import { AppLog } from '../../database/entities/app-log.entity';
import { ciLike, likeContains } from '../../core/pagination';

const DAY = 86_400_000;

export const toDto = (r: AppLog): LogEntryDto => ({
  id: String(r.id), ts: new Date(r.ts).toISOString(), level: r.level as LogLevel, source: r.source as LogSource, context: r.context,
  message: r.message, traceId: r.traceId, otelTraceId: r.otelTraceId ?? null, sessionId: r.sessionId, userId: r.userId == null ? null : String(r.userId),
  method: r.method, path: r.path, status: r.status, durationMs: r.durationMs, jobName: r.jobName, stack: r.stack, fields: r.fields,
});
/** Pre-auth rows are shown with limited fields only. */
const limited = (d: LogEntryDto): LogEntryDto => ({ ...d, context: null, userId: null, stack: null, fields: null, durationMs: null, jobName: null });

function parseDate(v: string | undefined, name: string): Date | undefined {
  if (v === undefined || v === '') return undefined;
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) throw new BadRequestException(`Tham số ${name} không hợp lệ`);
  return d;
}

@Injectable()
export class LogQueryService {
  constructor(private readonly ds: DataSource) {}

  private base(): SelectQueryBuilder<AppLog> { return this.ds.getRepository(AppLog).createQueryBuilder('l'); }

  async list(organizationId: string, q: LogListQuery): Promise<LogListResponse> {
    const to = parseDate(q.to, 'to') ?? new Date();
    const explicitFrom = parseDate(q.from, 'from');
    const from = explicitFrom ?? new Date(to.getTime() - LOGS_DEFAULT_WINDOW_HOURS * 3_600_000);
    if (from > to) throw new BadRequestException('Khoảng thời gian không hợp lệ');
    if (to.getTime() - from.getTime() > LOGS_MAX_RANGE_DAYS * DAY) throw new BadRequestException(`Khoảng thời gian tối đa ${LOGS_MAX_RANGE_DAYS} ngày`);
    const term = q.q?.trim();
    if (term) {
      if (!explicitFrom) throw new BadRequestException('Tìm theo nội dung cần kèm tham số from');
      if (term.length > LOGS_MAX_QUERY_LENGTH) throw new BadRequestException('Từ khóa quá dài');
    }
    const limit = Math.min(Math.max(Math.trunc(Number(q.limit)) || 50, 1), LOGS_MAX_LIMIT);
    const qb = this.base().where('l.organization_id = :org', { org: organizationId }).andWhere('l.ts >= :from AND l.ts <= :to', { from, to });
    if (q.traceId) qb.andWhere('l.trace_id = :t', { t: q.traceId });
    if (q.sessionId) qb.andWhere('l.session_id = :s', { s: q.sessionId });
    if (q.userId && isDecimalId(q.userId)) qb.andWhere('l.user_id = :u', { u: q.userId });
    else if (q.userId) return { items: [], nextCursor: null };
    if (q.level) qb.andWhere('l.level = :lv', { lv: q.level });
    if (term) qb.andWhere(ciLike('l.message', ':term'), { term: likeContains(term) });
    if (q.cursor) {
      const m = /^(\d{1,15})\.(\d{1,20})$/.exec(q.cursor);
      if (!m || !isDecimalId(m[2])) throw new BadRequestException('Con trỏ không hợp lệ');
      qb.andWhere('(l.ts < :cts OR (l.ts = :cts AND l.id < :cid))', { cts: new Date(Number(m[1])), cid: m[2] });
    }
    const rows = await qb.orderBy('l.ts', 'DESC').addOrderBy('l.id', 'DESC').take(limit + 1).getMany();
    const page = rows.slice(0, limit);
    const last = page[page.length - 1];
    return { items: page.map(toDto), nextCursor: rows.length > limit && last ? `${new Date(last.ts).getTime()}.${last.id}` : null };
  }

  /** This org only; an unknown or foreign trace id gives an empty list. Oldest first. */
  async trace(organizationId: string, traceId: string): Promise<LogEntryDto[]> {
    if (!/^[\w.:-]{1,64}$/.test(traceId)) return [];
    const rows = await this.base().where('l.organization_id = :org AND l.trace_id = :t', { org: organizationId, t: traceId })
      .orderBy('l.ts', 'ASC').addOrderBy('l.id', 'ASC').take(1000).getMany();
    return rows.map(toDto);
  }

  /**
   * For bug reports (H2): the user's own rows of the window by session/trace plus their warn/error rows. Pre-auth rows
   * (organization_id IS NULL) are included ONLY when matched by `sessionId` within the window, with limited fields. Callers (H2) must pass
   * the sessionId of the authenticated request context (ALS), never one taken from a request body. `traceIds` match the caller's own org rows only.
   */
  async recentForUser(a: { orgId: string; userId: string; sessionId?: string; traceIds?: string[]; sinceMinutes: number }): Promise<LogEntryDto[]> {
    const since = new Date(Date.now() - Math.min(Math.max(a.sinceMinutes, 1), LOGS_MAX_RANGE_DAYS * 1440) * 60_000);
    const ids = (a.traceIds ?? []).filter((t) => /^[\w.:-]{1,64}$/.test(t)).slice(0, 200);
    const sid = a.sessionId && /^[\w.:-]{1,64}$/.test(a.sessionId) ? a.sessionId : undefined;
    const mine = this.base().where('l.organization_id = :org AND l.user_id = :uid AND l.ts >= :since', { org: a.orgId, uid: a.userId, since })
      .andWhere(`(l.level IN ('warn','error')${sid ? ' OR l.session_id = :sid' : ''}${ids.length ? ' OR l.trace_id IN (:...ids)' : ''})`, { sid, ids })
      .orderBy('l.ts', 'DESC').take(2000);
    const own = await mine.getMany();
    let pre: AppLog[] = [];
    if (sid) {
      pre = await this.base().where('l.organization_id IS NULL AND l.session_id = :sid AND l.ts >= :since', { sid, since })
        .orderBy('l.ts', 'DESC').take(500).getMany();
    }
    const out = [...own.map(toDto), ...pre.map((r) => limited(toDto(r)))];
    return out.sort((x, y) => (x.ts < y.ts ? -1 : x.ts > y.ts ? 1 : Number(BigInt(x.id) - BigInt(y.id)))).slice(-2000);
  }
}
