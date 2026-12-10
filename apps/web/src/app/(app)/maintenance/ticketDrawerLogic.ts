import { TICKET_STATUSES, TICKET_STATUS_LABELS, TICKET_STATUS_STEP_LABELS, TICKET_TRANSITIONS, type TicketDetailDto, type TicketDto, type TicketEventDto, type TicketStatus } from '@dt/shared';
import { VN_OFFSET_MS, type Step } from '@/core';

/** `dd/MM HH:mm` in Vietnam time (UTC+7). */
export function formatStepAt(iso: string): string {
  const d = new Date(new Date(iso).getTime() + VN_OFFSET_MS);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(d.getUTCDate())}/${p(d.getUTCMonth() + 1)} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}`;
}

/** Time of the first event that moved the ticket into `status`; null when it never did. */
export function firstEventAt(events: Pick<TicketEventDto, 'toStatus' | 'at'>[], status: TicketStatus): string | null {
  let best: string | null = null;
  for (const e of events) if (e.toStatus === status && (best === null || e.at < best)) best = e.at;
  return best;
}

/** Stepper over the four statuses: earlier = done, the current one = current (done once completed), later = todo. `at` from the events, "—" when none. */
export function stepperSteps(t: Pick<TicketDetailDto, 'status' | 'events'>): Step[] {
  const cur = TICKET_STATUSES.indexOf(t.status);
  return TICKET_STATUSES.map((s, i) => {
    const at = firstEventAt(t.events, s);
    return { label: TICKET_STATUS_STEP_LABELS[s], state: i < cur || t.status === 'hoan_thanh' ? 'done' : i === cur ? 'current' : 'todo', at: at ? formatStepAt(at) : null };
  });
}

/** Valid next statuses, mirroring the server rules (shared `TICKET_TRANSITIONS`). */
export const allowedTransitions = (status: TicketStatus): readonly TicketStatus[] => TICKET_TRANSITIONS[status];

export const ASSIGNEE_REQUIRED = 'Cần phân công kỹ thuật viên trước khi bắt đầu xử lý';
export const TICKET_LOCKED_REASON = 'Phiếu đã hoàn thành nên bị khóa: không thể sửa checklist hoặc ghi chú';
export const NOTE_REQUIRED = 'Vui lòng nhập lý do khách hàng chưa xác nhận';

export type TransitionGuard = { kind: 'assignee'; message: string } | { kind: 'note'; message: string } | null;
/** What must be settled before calling the API: moving to `dang_xu_ly` needs an assignee; sending back from `cho_khach_xac_nhan` needs a note. */
export function transitionGuard(t: Pick<TicketDto, 'status' | 'assignee'>, to: TicketStatus): TransitionGuard {
  if (to === 'dang_xu_ly' && !t.assignee) return { kind: 'assignee', message: ASSIGNEE_REQUIRED };
  if (to === 'dang_xu_ly' && t.status === 'cho_khach_xac_nhan') return { kind: 'note', message: NOTE_REQUIRED };
  return null;
}

export const transitionLabel = (to: TicketStatus) => `Chuyển sang "${TICKET_STATUS_LABELS[to]}"`;

/** "Anh Trần Quốc Bảo – 0912 345 678" */
export function contactLine(c: NonNullable<TicketDto['customer']>): string {
  const name = [c.contactSalutation, c.contactName].filter(Boolean).join(' ');
  return [name, c.phone].filter(Boolean).join(' – ') || '—';
}
