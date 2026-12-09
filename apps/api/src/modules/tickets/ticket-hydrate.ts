import type { DataSource } from 'typeorm';
import { In } from 'typeorm';
import type { TicketAssignee, TicketDto } from '@dt/shared';
import { Alert } from '../../database/entities/alert.entity';
import { File } from '../../database/entities/file.entity';
import { Customer } from '../../database/entities/customer.entity';
import { Site } from '../../database/entities/site.entity';
import type { Ticket } from '../../database/entities/ticket.entity';
import { User } from '../../database/entities/user.entity';

export const assigneeOf = (u: Pick<User, 'id' | 'fullName' | 'email'> | undefined): TicketAssignee | null => (u ? { id: u.id, fullName: u.fullName, email: u.email } : null);

const uniq = (xs: (string | null)[]): string[] => [...new Set(xs.filter((x): x is string => !!x))];

/** Names for tickets (org-scoped lookups, no joins; soft-deleted sites/users still resolve so history stays readable). `today` = local date. */
export async function hydrateTickets(ds: DataSource, org: string, rows: Ticket[], today: string): Promise<TicketDto[]> {
  if (!rows.length) return [];
  const siteIds = uniq(rows.map((r) => r.siteId));
  const userIds = uniq(rows.map((r) => r.assigneeId));
  const alertIds = uniq(rows.map((r) => r.alertId));
  const sites = await ds.getRepository(Site).find({ where: { organizationId: org, id: In(siteIds) }, select: { id: true, name: true, slug: true, customerId: true }, withDeleted: true });
  const [customers, users, alerts, files] = await Promise.all([
    sites.length ? ds.getRepository(Customer).find({ where: { organizationId: org, id: In(uniq(sites.map((s) => s.customerId))) }, withDeleted: true }) : [],
    userIds.length ? ds.getRepository(User).find({ where: { organizationId: org, id: In(userIds) }, select: { id: true, fullName: true, email: true }, withDeleted: true }) : [],
    alertIds.length ? ds.getRepository(Alert).find({ where: { organizationId: org, id: In(alertIds) }, select: { id: true, title: true, severity: true, status: true } }) : [],
    ds.getRepository(File).createQueryBuilder('f').select('f.entity_id', 'id').addSelect('COUNT(*)', 'n')
      .where('f.organization_id = :org AND f.entity_type = :type AND f.entity_id IN (:...ids)', { org, type: 'ticket', ids: rows.map((r) => r.id) }).groupBy('f.entity_id').getRawMany<{ id: string; n: string }>(),
  ]);
  const attachments = new Map(files.map((f) => [String(f.id), Number(f.n)]));
  return rows.map((t) => {
    const s = sites.find((x) => x.id === t.siteId);
    const c = s && customers.find((x) => x.id === s.customerId);
    const a = t.alertId ? alerts.find((x) => x.id === t.alertId) : undefined;
    const dueDate = t.dueDate ? String(t.dueDate).slice(0, 10) : null;
    return {
      id: t.id, code: t.code, siteId: t.siteId, siteName: s?.name ?? null, siteSlug: s?.slug ?? null,
      customer: c ? {
        id: c.id, name: c.name, contactName: c.contactName ?? null, contactSalutation: c.contactSalutation ?? null, contactTitle: c.contactTitle ?? null,
        phone: c.phone ?? null, email: c.email ?? null,
      } : null,
      alert: a ? { id: a.id, title: a.title, severity: a.severity, status: a.status } : null,
      alertId: t.alertId, analysisId: t.analysisId, title: t.title, issue: t.issue, priority: t.priority, status: t.status,
      assignee: assigneeOf(users.find((x) => x.id === t.assigneeId)), dueDate,
      overdue: t.status !== 'hoan_thanh' && dueDate !== null && dueDate < today,
      notes: t.notes, checklist: t.checklist ?? [], createdAt: t.createdAt.toISOString(), updatedAt: t.updatedAt.toISOString(),
      completedAt: t.completedAt ? t.completedAt.toISOString() : null, attachmentCount: attachments.get(t.id) ?? 0,
    };
  });
}
