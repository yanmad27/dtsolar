import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, In, Repository, type EntityManager, type SelectQueryBuilder } from 'typeorm';
import {
  RoleCode, TICKET_STATUS_LABELS, TICKET_TRANSITIONS,
  type TicketDetailDto, type TicketDto, type TicketEventDto, type TicketListResponse, type TicketKpis, type TicketStatus, type TicketSummary,
} from '@dt/shared';
import type { AuthUser } from '../../common/decorators';
import { appError, isDupKey } from '../../core/errors';
import { ciLike, envelope, likeContains, resolvePage } from '../../core/pagination';
import { RealtimeEmitter } from '../../core/realtime';
import { TenantCrudService } from '../../core/tenant-crud.service';
import { isDecimalId } from '../../core/validators';
import { AlertAnalysis } from '../../database/entities/alert-analysis.entity';
import { Alert } from '../../database/entities/alert.entity';
import { Site } from '../../database/entities/site.entity';
import { TicketEvent } from '../../database/entities/ticket-event.entity';
import { Ticket } from '../../database/entities/ticket.entity';
import { User } from '../../database/entities/user.entity';
import { lockOwned } from '../../database/lock-owned';
import { AlertsService } from '../alerts/alerts.service';
import { addDays, DAY_MS, isValidDate, localDateOf, localDayStart } from '../telemetry/time';
import { Clock } from '../../core/clock';
import './tickets.events';
import { assigneeOf, hydrateTickets } from './ticket-hydrate';
import type { ChangeStatusDto, CreateTicketDto, ListTicketsQuery, UpdateTicketDto } from './tickets.dto';

/** Board membership of the range `[:from, :to)`: open tickets by creation, completed tickets by completion. */
const BOARD_RANGE = "((t.status <> 'hoan_thanh' AND t.created_at >= :from AND t.created_at < :to) OR (t.status = 'hoan_thanh' AND t.completed_at >= :from AND t.completed_at < :to))";
const MAX_RANGE_DAYS = 366;
const MIN_YEAR = 2000;
interface Range { explicit: boolean; from: Date; to: Date }
const NOT_FOUND = 'Không tìm thấy phiếu bảo trì';
const ASSIGNABLE_ROLES: string[] = [RoleCode.OWNER, RoleCode.MANAGER, RoleCode.TECHNICIAN];
/** `NNNN` has 4 digits: at most this many tickets per organization per local day. */
const MAX_PER_DAY = 9999;
const TECH_ONLY_ASSIGNED = 'Kỹ thuật viên chỉ được cập nhật phiếu được giao cho mình';
/** Fields a TECHNICIAN may edit on an assigned ticket. */
const TECH_FIELDS = new Set(['notes', 'checklist']);

@Injectable()
export class TicketsService extends TenantCrudService<Ticket> {
  protected readonly notFoundMessage = NOT_FOUND;
  protected readonly duplicateMessage = 'Mã phiếu bảo trì đã tồn tại';
  protected readonly alias = 't';
  private readonly log = new Logger(TicketsService.name);

  constructor(
    @InjectRepository(Ticket) repo: Repository<Ticket>, private readonly ds: DataSource, private readonly clock: Clock,
    private readonly alerts: AlertsService, private readonly realtime: RealtimeEmitter,
  ) { super(repo); }

  private async today(org: string): Promise<string> { return localDateOf(await this.clock.now(org)); }
  private async toDtos(org: string, rows: Ticket[]): Promise<TicketDto[]> { return hydrateTickets(this.ds, org, rows, await this.today(org)); }

  // ---- read -------------------------------------------------------------------------------------------------------

  /** Board of the header range `[from, to)`: open tickets CREATED in it plus completed tickets COMPLETED in it. No range = every ticket. */
  async list(u: AuthUser, q: ListTicketsQuery): Promise<TicketListResponse> {
    const range = await this.parseRange(u.organizationId, q.from, q.to);
    const filters = (qb: SelectQueryBuilder<Ticket>): void => {
      if (q.status) qb.andWhere('t.status = :status', { status: q.status });
      if (q.priority) qb.andWhere('t.priority = :priority', { priority: q.priority });
      if (q.siteId) qb.andWhere('t.site_id = :siteId', { siteId: q.siteId });
      if (q.assigneeId) qb.andWhere('t.assignee_id = :assigneeId', { assigneeId: q.assigneeId });
      if (range.explicit) qb.andWhere(BOARD_RANGE, { from: range.from, to: range.to });
      if (q.q) {
        qb.andWhere(
          `(${ciLike('t.code', ':l')} OR ${ciLike('t.title', ':l')} OR ${ciLike('t.issue', ':l')}`
          + ` OR t.site_id IN (SELECT s.id FROM sites s WHERE s.organization_id = t.organization_id AND ${ciLike('s.name', ':l')})`
          + ` OR t.assignee_id IN (SELECT a.id FROM users a WHERE a.organization_id = t.organization_id AND ${ciLike('a.full_name', ':l')}))`,
          { l: likeContains(q.q) },
        );
      }
    };
    // Own paging (core's `getPage` ties on id ASC; the board needs `updated_at DESC, id DESC`): ids first, then the rows.
    const { page, pageSize } = resolvePage(q, 20);
    const sortable: Record<string, string> = { createdAt: 't.created_at', updatedAt: 't.updated_at', dueDate: 't.due_date', code: 't.code' };
    const known = q.sort !== undefined && Object.prototype.hasOwnProperty.call(sortable, q.sort);
    const col = known ? sortable[q.sort!] : sortable.updatedAt;
    const dir = ((known ? q.order : undefined) ?? 'desc').toUpperCase() as 'ASC' | 'DESC';
    const total = await this.queryOwned(u, filters).getCount();
    const idRows = await this.queryOwned(u, (qb) => { filters(qb); qb.select('t.id', 'id').orderBy(col, dir).addOrderBy('t.id', dir).offset((page - 1) * pageSize).limit(pageSize); }).getRawMany<{ id: string }>();
    const ids = idRows.map((r) => String(r.id));
    const found = ids.length ? await this.repo.find({ where: { organizationId: u.organizationId, id: In(ids) } }) : [];
    const rows = ids.map((id) => found.find((t) => t.id === id)).filter((t): t is Ticket => !!t);
    return envelope(await this.toDtos(u.organizationId, rows), total, page, pageSize, await this.summary(u, range, q.siteId));
  }

  /** `from`/`to`: `yyyy-MM-dd` = that VN midnight, or an ISO instant. Both or neither; no range = the 7 VN days ending today (KPIs only). */
  private async parseRange(org: string, from?: string, to?: string): Promise<Range> {
    if (!from && !to) {
      const today = await this.today(org);
      return { explicit: false, from: localDayStart(addDays(today, -6)), to: localDayStart(addDays(today, 1)) };
    }
    if (!from || !to) throw appError('VALIDATION', 'Cần nhập cả ngày bắt đầu và ngày kết thúc');
    const bound = (v: string): Date => {
      if (/^\d{4}-\d{2}-\d{2}$/.test(v)) { if (!isValidDate(v)) throw appError('VALIDATION', 'Ngày không hợp lệ'); return localDayStart(v); }
      if (!isValidDate(v.slice(0, 10))) throw appError('VALIDATION', 'Ngày không hợp lệ'); // 2026-02-30T00:00:00Z would roll over
      const d = new Date(v);
      if (Number.isNaN(d.getTime())) throw appError('VALIDATION', 'Ngày không hợp lệ');
      return d;
    };
    const r = { explicit: true, from: bound(from), to: bound(to) };
    if (r.from.getFullYear() < MIN_YEAR || r.to.getFullYear() < MIN_YEAR) throw appError('VALIDATION', `Ngày phải từ năm ${MIN_YEAR}`);
    if (r.to.getTime() <= r.from.getTime()) throw appError('VALIDATION', 'Khoảng thời gian không hợp lệ');
    if (r.to.getTime() - r.from.getTime() > MAX_RANGE_DAYS * DAY_MS) throw appError('VALIDATION', `Khoảng thời gian tối đa ${MAX_RANGE_DAYS} ngày`);
    return r;
  }

  /**
   * KPIs of the whole organization (or of one `siteId` of it) for the window `[from, to)` and the window of the same length before it.
   * open / in progress / overdue are SNAPSHOTS at T = min(window end, org now) rebuilt from `ticket_events`: status at T = `to_status` of the
   * latest event with `created_at <= T`; a ticket with none yet and `created_at <= T` is `moi_tao`; the due date is the stored one; overdue =
   * not completed and due strictly before the VN date of T. Completed is a flow: `completed_at` inside `[from, to)`.
   */
  async summary(u: Pick<AuthUser, 'organizationId'>, range?: Range, siteId?: string): Promise<TicketSummary> {
    const org = u.organizationId;
    const now = await this.clock.now(org);
    const today = localDateOf(now);
    const r = range ?? (await this.parseRange(org));
    const len = r.to.getTime() - r.from.getTime();
    const previousFrom = new Date(r.from.getTime() - len);
    const [current, previous] = await Promise.all([this.kpis(org, r.from, r.to, now, siteId), this.kpis(org, previousFrom, r.from, now, siteId)]);
    const byStatus: Record<TicketStatus, number> = { moi_tao: 0, dang_xu_ly: 0, cho_khach_xac_nhan: 0, hoan_thanh: 0 };
    const rows = await this.queryOwned(u, (qb) => {
      qb.select('t.status', 'status').addSelect('COUNT(*)', 'n').groupBy('t.status');
      if (siteId) qb.andWhere('t.site_id = :summarySite', { summarySite: siteId });
      if (r.explicit) qb.andWhere(BOARD_RANGE, { from: r.from, to: r.to });
    }).getRawMany<{ status: TicketStatus; n: string }>();
    for (const x of rows) byStatus[x.status] = Number(x.n);
    const weekStart = localDayStart(addDays(today, -((new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7)));
    const [{ n: week }] = await this.ds.query(`SELECT COUNT(*)::int n FROM tickets WHERE organization_id = $1 AND deleted_at IS NULL AND status = 'hoan_thanh' AND completed_at >= $2${siteId ? ' AND site_id = $3' : ''}`, siteId ? [org, weekStart, siteId] : [org, weekStart]);
    return { ...current, previous, range: { from: r.from.toISOString(), to: r.to.toISOString(), previousFrom: previousFrom.toISOString() }, completedThisWeek: Number(week), byStatus };
  }

  private async kpis(org: string, from: Date, to: Date, now: Date, siteId?: string): Promise<TicketKpis> {
    const siteSql = (n: number) => (siteId ? ` AND t.site_id = $${n}` : '');
    const at = to.getTime() < now.getTime() ? to : now; // snapshot instant T = min(window end, org now); events AT T are included
    const day = localDateOf(at); // "today" at T (VN date of T itself)
    const [snap] = await this.ds.query(
      `SELECT COALESCE(SUM((s.st IN ('moi_tao','dang_xu_ly','cho_khach_xac_nhan'))::int), 0)::int AS open, COALESCE(SUM((s.st = 'dang_xu_ly')::int), 0)::int AS in_progress,
              COALESCE(SUM((s.st IN ('moi_tao','dang_xu_ly','cho_khach_xac_nhan') AND s.due_date < $1)::int), 0)::int AS overdue
         FROM (SELECT t.due_date,
                      COALESCE((SELECT e.to_status FROM ticket_events e WHERE e.organization_id = t.organization_id AND e.ticket_id = t.id AND e.to_status IS NOT NULL AND e.created_at <= $2
                                 ORDER BY e.created_at DESC, e.id DESC LIMIT 1), CASE WHEN t.created_at <= $3 THEN 'moi_tao' END) AS st
                 FROM tickets t WHERE t.organization_id = $4 AND t.deleted_at IS NULL${siteSql(5)}) s`,
      siteId ? [day, at, at, org, siteId] : [day, at, at, org],
    );
    const [{ n }] = await this.ds.query(`SELECT COUNT(*)::int n FROM tickets t WHERE t.organization_id = $1 AND t.deleted_at IS NULL AND t.status = 'hoan_thanh' AND t.completed_at >= $2 AND t.completed_at < $3${siteSql(4)}`, siteId ? [org, from, to, siteId] : [org, from, to]);
    return { open: Number(snap.open), inProgress: Number(snap.in_progress), overdue: Number(snap.overdue), completed: Number(n) };
  }

  async get(u: AuthUser, id: string): Promise<TicketDetailDto> {
    const t = await this.findOwned(u, id);
    return this.detail(u.organizationId, t);
  }

  private async detail(org: string, t: Ticket): Promise<TicketDetailDto> {
    const [dto] = await this.toDtos(org, [t]);
    const events = await this.ds.getRepository(TicketEvent).find({ where: { organizationId: org, ticketId: t.id }, order: { createdAt: 'ASC', id: 'ASC' } });
    const userIds = [...new Set(events.flatMap((e) => [e.actorId, e.assigneeId]).filter((x): x is string => !!x))];
    const users = userIds.length ? await this.ds.getRepository(User).find({ where: { organizationId: org, id: In(userIds) }, select: { id: true, fullName: true, email: true }, withDeleted: true }) : [];
    const byId = (id: string | null) => (id ? users.find((x) => x.id === id) : undefined);
    const mapped: TicketEventDto[] = events.map((e) => {
      const actor = byId(e.actorId);
      return {
        id: e.id, type: e.type, fromStatus: e.fromStatus, toStatus: e.toStatus, assignee: assigneeOf(byId(e.assigneeId)),
        actor: actor ? { id: actor.id, fullName: actor.fullName } : null, note: e.note, at: e.createdAt.toISOString(),
      };
    });
    return { ...dto, events: mapped };
  }

  // ---- create (idempotent per alert) ------------------------------------------------------------------------------

  /** `created: false` = an open ticket of that alert already existed and is returned unchanged (other body fields are ignored). */
  async create(u: AuthUser, dto: CreateTicketDto): Promise<{ ticket: TicketDto; created: boolean }> {
    if (u.role === RoleCode.TECHNICIAN) throw appError('FORBIDDEN', 'Kỹ thuật viên không được tạo phiếu bảo trì');
    if (dto.dueDate && !isValidDate(dto.dueDate)) throw appError('VALIDATION', 'Hạn xử lý không hợp lệ');
    const alert = dto.alertId ? await this.assertOwned(Alert, dto.alertId, u, 'Không tìm thấy cảnh báo') : null;
    if (alert && dto.siteId && dto.siteId !== alert.siteId) throw appError('VALIDATION', 'Công trình không khớp với cảnh báo');
    const siteId = alert?.siteId ?? dto.siteId;
    if (!siteId) throw appError('VALIDATION', 'Cần chọn công trình hoặc cảnh báo');
    const site = await this.assertOwned(Site, siteId, u, 'Không tìm thấy công trình');
    const title = dto.title || alert?.title;
    if (!title) throw appError('VALIDATION', 'Thiếu tiêu đề phiếu');
    let analysisId: string | null = null;
    if (dto.analysisId) {
      if (!alert) throw appError('VALIDATION', 'Phân tích chỉ dùng được cùng với cảnh báo');
      // A same-org analysis of ANOTHER alert is as invisible as a foreign one.
      const an = await this.ds.getRepository(AlertAnalysis).findOne({ where: { id: dto.analysisId, alertId: alert.id, organizationId: u.organizationId }, select: { id: true } });
      if (!an) throw appError('NOT_FOUND', 'Không tìm thấy phân tích');
      analysisId = an.id;
    } else if (alert) {
      analysisId = (await this.ds.getRepository(AlertAnalysis).findOne({ where: { alertId: alert.id, organizationId: u.organizationId }, order: { version: 'DESC' }, select: { id: true } }))?.id ?? null;
    }
    if (dto.assigneeId) await this.assertAssignable(this.ds.manager, u.organizationId, dto.assigneeId);

    const run = (): Promise<{ row: Ticket; created: boolean }> => this.ds.transaction(async (m) => {
      // Site row lock (same lock as publish/delete): a draft site is not operational, so no ticket may reference it.
      const locked = await lockOwned(m, Site, site.id, u.organizationId, 'Không tìm thấy công trình');
      if (locked.status === 'ban_nhap') throw appError('CONFLICT', 'Công trình đang là bản nháp, chưa thể tạo phiếu bảo trì');
      if (alert) {
        await lockOwned(m, Alert, alert.id, u.organizationId, 'Không tìm thấy cảnh báo'); // serialises creates per alert
        const open = await m.getRepository(Ticket).findOne({ where: { organizationId: u.organizationId, openAlertId: alert.id } });
        if (open) return { row: open, created: false };
        const fresh = await m.getRepository(Alert).findOneByOrFail({ id: alert.id, organizationId: u.organizationId });
        if (fresh.status !== 'mo') throw appError('CONFLICT', 'Cảnh báo này đã được xử lý');
      }
      const now = await this.clock.now(u.organizationId, m);
      const code = await this.nextCode(m, u.organizationId, localDateOf(now));
      const row = await m.getRepository(Ticket).save(m.getRepository(Ticket).create({
        organizationId: u.organizationId, code, siteId: site.id, alertId: alert?.id ?? null, openAlertId: alert?.id ?? null, analysisId,
        title, issue: dto.issue ?? null, priority: dto.priority ?? alert?.severity ?? 'trung_binh', status: 'moi_tao', assigneeId: dto.assigneeId ?? null, createdAt: now,
        dueDate: dto.dueDate ?? null, notes: dto.notes ?? null, checklist: dto.checklist ?? [], completedAt: null, createdBy: u.userId, updatedBy: u.userId,
      }));
      await this.event(m, u, row.id, { type: 'created', toStatus: 'moi_tao', createdAt: now });
      if (row.assigneeId) await this.event(m, u, row.id, { type: 'assigned', assigneeId: row.assigneeId, createdAt: now });
      return { row, created: true };
    });
    let out: { row: Ticket; created: boolean };
    try {
      out = await run();
    } catch (e) {
      // Backstop for the unique (organization_id, open_alert_id): another create won; return its ticket.
      if (!alert || !isDupKey(e)) throw e;
      const open = await this.ds.getRepository(Ticket).findOne({ where: { organizationId: u.organizationId, openAlertId: alert.id } });
      if (!open) throw e;
      out = { row: open, created: false };
    }
    const [ticket] = await this.toDtos(u.organizationId, [out.row]);
    if (out.created) await this.emit(u.organizationId, 'ticket.created', { ticket });
    return { ticket, created: out.created };
  }

  /** `BT-YYMMDD-NNNN`: atomic per (organization, local day) counter; the row lock lives until the creating transaction ends. */
  private async nextCode(m: EntityManager, org: string, localDate: string): Promise<string> {
    const day = localDate.slice(2, 4) + localDate.slice(5, 7) + localDate.slice(8, 10);
    const [{ n }] = await m.query(
      'INSERT INTO ticket_sequences (organization_id, day, last_value) VALUES ($1, $2, 1) ON CONFLICT (organization_id, day) DO UPDATE SET last_value = ticket_sequences.last_value + 1 RETURNING last_value AS n',
      [org, day],
    );
    // Rolled back with the creating transaction, so the counter keeps its last valid value (no gap, no 5-digit code).
    if (Number(n) > MAX_PER_DAY) throw appError('CONFLICT', `Đã đạt giới hạn ${MAX_PER_DAY} phiếu bảo trì trong ngày`);
    return `BT-${day}-${String(Number(n)).padStart(4, '0')}`;
  }

  private async event(m: EntityManager, u: AuthUser, ticketId: string, e: Partial<TicketEvent> & Pick<TicketEvent, 'type'>): Promise<void> {
    await m.getRepository(TicketEvent).save(m.getRepository(TicketEvent).create({
      organizationId: u.organizationId, ticketId, fromStatus: null, toStatus: null, assigneeId: null, note: null, ...e, actorId: u.userId, createdBy: u.userId, updatedBy: u.userId,
    }));
  }

  /** Same-org active user with an assignable role; foreign/missing -> 404, own-org but ineligible -> 400. */
  private async assertAssignable(m: EntityManager, org: string, assigneeId: string): Promise<User> {
    const user = isDecimalId(assigneeId) ? await m.getRepository(User).findOne({ where: { id: assigneeId, organizationId: org }, relations: { role: true } }) : null;
    if (!user) throw appError('NOT_FOUND', 'Không tìm thấy kỹ thuật viên');
    if (!user.isActive || !user.role || !ASSIGNABLE_ROLES.includes(user.role.code)) throw appError('VALIDATION', 'Người dùng này không thể được giao phiếu bảo trì');
    return user;
  }

  // ---- update fields ----------------------------------------------------------------------------------------------

  async update(u: AuthUser, id: string, dto: UpdateTicketDto): Promise<TicketDto> {
    const first = await this.findOwned(u, id);
    const keys = (Object.keys(dto) as (keyof UpdateTicketDto)[]).filter((k) => dto[k] !== undefined);
    if (u.role === RoleCode.TECHNICIAN) {
      if (first.assigneeId !== u.userId) throw appError('FORBIDDEN', TECH_ONLY_ASSIGNED);
      if (keys.some((k) => !TECH_FIELDS.has(k))) throw appError('FORBIDDEN', 'Kỹ thuật viên chỉ được sửa ghi chú và danh mục kiểm tra');
    }
    if (dto.dueDate && !isValidDate(dto.dueDate)) throw appError('VALIDATION', 'Hạn xử lý không hợp lệ');
    if (dto.assigneeId) await this.assertAssignable(this.ds.manager, u.organizationId, dto.assigneeId);
    const now = await this.clock.now(u.organizationId);
    const row = await this.ds.transaction(async (m) => {
      const t = await lockOwned(m, Ticket, id, u.organizationId, NOT_FOUND);
      if (t.status === 'hoan_thanh') throw appError('CONFLICT', 'Phiếu đã hoàn thành, không thể chỉnh sửa');
      if (u.role === RoleCode.TECHNICIAN && t.assigneeId !== u.userId) throw appError('FORBIDDEN', TECH_ONLY_ASSIGNED);
      const patch: Partial<Ticket> = { updatedBy: u.userId };
      if (dto.title !== undefined) patch.title = dto.title;
      if (dto.issue !== undefined) patch.issue = dto.issue;
      if (dto.priority !== undefined) patch.priority = dto.priority;
      if (dto.dueDate !== undefined) patch.dueDate = dto.dueDate;
      if (dto.notes !== undefined) patch.notes = dto.notes;
      if (dto.checklist !== undefined) patch.checklist = dto.checklist;
      const reassign = dto.assigneeId !== undefined && dto.assigneeId !== t.assigneeId;
      if (dto.assigneeId !== undefined) patch.assigneeId = dto.assigneeId;
      await m.getRepository(Ticket).update({ id: t.id, organizationId: u.organizationId }, patch);
      if (reassign) await this.event(m, u, t.id, { type: 'assigned', assigneeId: dto.assigneeId ?? null, createdAt: now });
      return m.getRepository(Ticket).findOneByOrFail({ id: t.id, organizationId: u.organizationId });
    });
    const [ticket] = await this.toDtos(u.organizationId, [row]);
    await this.emit(u.organizationId, 'ticket.updated', { ticket });
    return ticket;
  }

  // ---- status -----------------------------------------------------------------------------------------------------

  async changeStatus(u: AuthUser, id: string, dto: ChangeStatusDto): Promise<TicketDto> {
    const first = await this.findOwned(u, id);
    if (u.role === RoleCode.TECHNICIAN && first.assigneeId !== u.userId) throw appError('FORBIDDEN', TECH_ONLY_ASSIGNED);
    const to = dto.status;
    const now = await this.clock.now(u.organizationId);
    const { row, from, resolved } = await this.ds.transaction(async (m) => {
      const t = await lockOwned(m, Ticket, id, u.organizationId, NOT_FOUND);
      if (u.role === RoleCode.TECHNICIAN && t.assigneeId !== u.userId) throw appError('FORBIDDEN', TECH_ONLY_ASSIGNED);
      const prev = t.status;
      if (prev === to) throw appError('CONFLICT', `Phiếu đã ở trạng thái "${TICKET_STATUS_LABELS[to]}"`);
      if (!TICKET_TRANSITIONS[prev].includes(to)) {
        throw appError('CONFLICT', prev === 'hoan_thanh' ? 'Phiếu đã hoàn thành, không thể đổi trạng thái' : `Không thể chuyển phiếu từ "${TICKET_STATUS_LABELS[prev]}" sang "${TICKET_STATUS_LABELS[to]}"`);
      }
      if (to === 'dang_xu_ly' && prev === 'cho_khach_xac_nhan' && !dto.note) throw appError('VALIDATION', 'Vui lòng nhập lý do khách hàng chưa xác nhận');
      if (to === 'dang_xu_ly' && !t.assigneeId) throw appError('CONFLICT', 'Cần phân công kỹ thuật viên trước khi bắt đầu xử lý');
      const patch: Partial<Ticket> = { status: to, updatedBy: u.userId };
      if (to === 'hoan_thanh') { patch.completedAt = now; patch.openAlertId = null; }
      await m.getRepository(Ticket).update({ id: t.id, organizationId: u.organizationId }, patch);
      await this.event(m, u, t.id, { type: 'status_changed', fromStatus: prev, toStatus: to, note: dto.note ?? null, createdAt: now });
      const done = to === 'hoan_thanh' && !!t.alertId && (await this.alerts.resolveForTicket(m, u.organizationId, t.alertId, u.userId));
      return { row: await m.getRepository(Ticket).findOneByOrFail({ id: t.id, organizationId: u.organizationId }), from: prev, resolved: done ? t.alertId : null };
    });
    const [ticket] = await this.toDtos(u.organizationId, [row]);
    await this.emit(u.organizationId, 'ticket.status_changed', { ticket, from, to, at: now.toISOString() });
    if (resolved) {
      const a = await this.ds.getRepository(Alert).findOne({ where: { id: resolved, organizationId: u.organizationId } });
      if (a) await this.emit(u.organizationId, 'alert.updated', { alert: (await this.alerts.toDtos(u.organizationId, [a]))[0] });
    }
    return ticket;
  }

  /** Delivery problems never fail a request that already committed. */
  private async emit<K extends Parameters<RealtimeEmitter['emitToOrg']>[1]>(org: string, event: K, payload: Parameters<RealtimeEmitter['emitToOrg']>[2] & object): Promise<void> {
    try { await this.realtime.emitToOrg(org, event, payload as never); } catch (e) { this.log.warn(`emit ${event} failed: ${(e as Error).message}`); }
  }
}
