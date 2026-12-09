import { definePermissions } from '../core/permissions';
import type { ListResponse } from '../core/pagination';
import type { AlertStatus } from './alerts';
import type { Severity, TicketStatus } from './domain';

/**
 * Tickets + technicians contract (docs/api-contract.md "Tickets"). IDs are decimal strings; instants ISO-8601 UTC;
 * `dueDate` is a local (UTC+7) calendar date `yyyy-MM-dd`.
 * `tickets:read|write` are legacy base permissions (features/base-permissions.ts); only `technicians:write` is new.
 */
export const TechnicianPermission = definePermissions(
  { WRITE: 'technicians:write' },
  { MANAGER: ['technicians:write'] },
);
export const TicketPermission = { READ: 'tickets:read', WRITE: 'tickets:write' } as const;

export const TICKET_STATUSES = ['moi_tao', 'dang_xu_ly', 'cho_khach_xac_nhan', 'hoan_thanh'] as const satisfies readonly TicketStatus[];
export const TICKET_PRIORITIES = ['cao', 'trung_binh', 'thap'] as const satisfies readonly Severity[];

/**
 * Allowed status moves (anything else is 409). `hoan_thanh` is terminal.
 * Backward: `cho_khach_xac_nhan -> dang_xu_ly` (customer rejects; a note is required).
 */
export const TICKET_TRANSITIONS: Record<TicketStatus, readonly TicketStatus[]> = {
  moi_tao: ['dang_xu_ly'],
  dang_xu_ly: ['cho_khach_xac_nhan'],
  cho_khach_xac_nhan: ['hoan_thanh', 'dang_xu_ly'],
  hoan_thanh: [],
};

/** Short stepper labels (the full labels are `TICKET_STATUS_LABELS`). */
export const TICKET_STATUS_STEP_LABELS: Record<TicketStatus, string> = {
  moi_tao: 'Mới tạo',
  dang_xu_ly: 'Đang xử lý',
  cho_khach_xac_nhan: 'Chờ xác nhận',
  hoan_thanh: 'Hoàn thành',
};

/** Notes limit (UI counter 0/500). */
export const TICKET_NOTES_MAX = 500;

export interface ChecklistItem { text: string; done: boolean }

export interface TicketAssignee { id: string; fullName: string; email: string }

export interface TicketDto {
  id: string;
  /** `BT-YYMMDD-NNNN` (local day of creation), unique per organization. */
  code: string;
  siteId: string;
  siteName: string | null;
  siteSlug: string | null;
  customer: {
    id: string;
    name: string;
    /** Contact person, form of address ("Anh"), role ("Giám đốc kỹ thuật"). */
    contactName: string | null;
    contactSalutation: string | null;
    contactTitle: string | null;
    phone: string | null;
    email: string | null;
  } | null;
  alert: { id: string; title: string; severity: Severity; status: AlertStatus } | null;
  alertId: string | null;
  analysisId: string | null;
  title: string;
  issue: string | null;
  priority: Severity;
  status: TicketStatus;
  assignee: TicketAssignee | null;
  dueDate: string | null;
  /** Past `dueDate` (local) and not completed. */
  overdue: boolean;
  notes: string | null;
  checklist: ChecklistItem[];
  createdAt: string;
  updatedAt: string;
  completedAt: string | null;
  /** Files linked with `entityType=ticket` (see `GET /files?entityType=ticket&entityId=`). */
  attachmentCount: number;
}

export type TicketEventType = 'created' | 'status_changed' | 'assigned';

export interface TicketEventDto {
  id: string;
  type: TicketEventType;
  fromStatus: TicketStatus | null;
  toStatus: TicketStatus | null;
  /** `assigned` events: the new assignee (null = unassigned). */
  assignee: TicketAssignee | null;
  actor: { id: string; fullName: string } | null;
  note: string | null;
  at: string;
}

export interface TicketDetailDto extends TicketDto { events: TicketEventDto[] }

/** The four KPI cards at one window. open / inProgress / overdue are snapshots at the window end, completed a flow inside the window. */
export interface TicketKpis { open: number; inProgress: number; overdue: number; completed: number }

/**
 * KPIs over the whole organization (not the filtered page). Window = `[from, to)` (default: the 7 VN days ending today);
 * `previous` is the window of the same length right before it. `byStatus` counts the board (range scope) per column.
 */
export interface TicketSummary extends TicketKpis {
  previous: TicketKpis;
  /** Instants (ISO, UTC) at VN midnights: current `[from, to)` and previous `[previousFrom, from)`. */
  range: { from: string; to: string; previousFrom: string };
  /** Completed since Monday 00:00 UTC+7 of the current week. Legacy (dashboard); the cards use `completed`. */
  completedThisWeek: number;
  byStatus: Record<TicketStatus, number>;
}
export type TicketListResponse = ListResponse<TicketDto, TicketSummary>;

export interface CreateTicketInput {
  siteId?: string;
  alertId?: string;
  analysisId?: string;
  title?: string;
  issue?: string | null;
  priority?: Severity;
  assigneeId?: string | null;
  dueDate?: string | null;
  notes?: string | null;
  checklist?: ChecklistItem[];
}
export type UpdateTicketInput = Partial<Pick<CreateTicketInput, 'title' | 'issue' | 'priority' | 'assigneeId' | 'dueDate' | 'notes' | 'checklist'>>;
export interface ChangeTicketStatusInput { status: TicketStatus; note?: string }

export interface TechnicianDto { id: string; fullName: string; email: string; isActive: boolean; openTickets: number }
export interface CreateTechnicianInput { fullName: string; email: string }
/** `temporaryPassword` is returned exactly once and never logged. */
export interface CreateTechnicianResponse { technician: TechnicianDto; temporaryPassword: string }

/** Socket events (room `org:<id>`). */
export interface TicketCreatedEvent { ticket: TicketDto }
export interface TicketUpdatedEvent { ticket: TicketDto }
export interface TicketStatusChangedEvent { ticket: TicketDto; from: TicketStatus; to: TicketStatus; at: string }
