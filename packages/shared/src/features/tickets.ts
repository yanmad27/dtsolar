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

export interface ChecklistItem { text: string; done: boolean }

export interface TicketAssignee { id: string; fullName: string; email: string }

export interface TicketDto {
  id: string;
  /** `BT-YYMMDD-NNNN` (local day of creation), unique per organization. */
  code: string;
  siteId: string;
  siteName: string | null;
  siteSlug: string | null;
  customer: { id: string; name: string; contactName: string | null; phone: string | null } | null;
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

/** KPI over the whole organization (not the filtered page). open = every status but hoan_thanh. */
export interface TicketSummary {
  open: number;
  inProgress: number;
  overdue: number;
  /** Completed since Monday 00:00 UTC+7 of the current week. */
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
