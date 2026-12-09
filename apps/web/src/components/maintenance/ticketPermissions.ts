import { RoleCode, TicketPermission, type TicketDto, type UserDto } from '@dt/shared';

type Actor = Pick<UserDto, 'id' | 'role' | 'permissions'> | null | undefined;
type Subject = Pick<TicketDto, 'assignee'>;

const canWrite = (u: Actor) => !!u?.permissions.includes(TicketPermission.WRITE);

/** POST /tickets and PATCH of assignee/priority/due date: tickets:write and not a TECHNICIAN (server: 403). */
export const canManageTickets = (u: Actor): boolean => canWrite(u) && u?.role !== RoleCode.TECHNICIAN;

/** Status changes and notes/checklist: tickets:write; a TECHNICIAN only on tickets assigned to them. */
export function canWorkOnTicket(u: Actor, t: Subject): boolean {
  if (!canWrite(u)) return false;
  return u?.role !== RoleCode.TECHNICIAN || t.assignee?.id === u.id;
}
