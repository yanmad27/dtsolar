import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { NOTIFICATIONS_LIMIT, type AlertSeenResponse, type AlertType, type NotificationsResponse, type Severity } from '@dt/shared';
import type { AuthUser } from '../../common/decorators';
import { Clock } from '../../core/clock';
import { appError } from '../../core/errors';
import { isDecimalId } from '../../core/validators';
import { AlertSeenState } from '../../database/entities/alert-seen-state.entity';
import { Alert } from '../../database/entities/alert.entity';
import { Site } from '../../database/entities/site.entity';

/** Alerts of a soft-deleted site are invisible (same rule as AlertsService). */
const ACTIVE_SITE = 's.id = a.siteId AND s.organizationId = a.organizationId AND s.deletedAt IS NULL';

@Injectable()
export class NotificationsService {
  constructor(@InjectDataSource() private readonly ds: DataSource, private readonly clock: Clock) {}

  private unseen(u: AuthUser): Promise<number> {
    return this.ds.getRepository(Alert).createQueryBuilder('a')
      .innerJoin(Site, 's', ACTIVE_SITE)
      .leftJoin(AlertSeenState, 'x', 'x.organizationId = a.organizationId AND x.alertId = a.id AND x.userId = :uid', { uid: u.userId })
      .where('a.organizationId = :org AND a.status = :open AND x.id IS NULL', { org: u.organizationId, open: 'mo' })
      .getCount();
  }

  async list(u: AuthUser): Promise<NotificationsResponse> {
    const rows = await this.ds.getRepository(Alert).createQueryBuilder('a')
      .innerJoin(Site, 's', ACTIVE_SITE)
      .leftJoin(AlertSeenState, 'x', 'x.organizationId = a.organizationId AND x.alertId = a.id AND x.userId = :uid', { uid: u.userId })
      .select(['a.id AS id', 'a.type AS type', 'a.severity AS severity', 'a.title AS title', 'a.siteId AS "siteId"', 's.name AS "siteName"', 'a.detectedAt AS "detectedAt"', 'x.id AS "seenId"'])
      .where('a.organizationId = :org AND a.status = :open', { org: u.organizationId, open: 'mo' })
      .orderBy('a.detectedAt', 'DESC').addOrderBy('a.id', 'DESC').limit(NOTIFICATIONS_LIMIT)
      .getRawMany<{ id: string; type: AlertType; severity: Severity; title: string; siteId: string; siteName: string | null; detectedAt: Date; seenId: string | null }>();
    return {
      unseenCount: await this.unseen(u),
      items: rows.map((r) => ({
        id: String(r.id), type: r.type, severity: r.severity, title: r.title, siteId: String(r.siteId), siteName: r.siteName,
        detectedAt: new Date(r.detectedAt).toISOString(), seen: r.seenId !== null, href: '/alerts-analysis',
      })),
    };
  }

  /** Idempotent. An alert of another org (or a missing one) is a 404. */
  async markSeen(u: AuthUser, id: string): Promise<AlertSeenResponse> {
    const alert = isDecimalId(id)
      ? await this.ds.getRepository(Alert).createQueryBuilder('a').innerJoin(Site, 's', ACTIVE_SITE).where('a.id = :id AND a.organizationId = :org', { id, org: u.organizationId }).getOne()
      : null;
    if (!alert) throw appError('NOT_FOUND', 'Không tìm thấy cảnh báo');
    const repo = this.ds.getRepository(AlertSeenState);
    const seenAt = await this.clock.now(u.organizationId);
    await repo.createQueryBuilder().insert().values({ organizationId: u.organizationId, userId: u.userId, alertId: alert.id, seenAt }).orIgnore().execute();
    const row = await repo.findOneOrFail({ where: { organizationId: u.organizationId, userId: u.userId, alertId: alert.id } });
    return { id: alert.id, seen: true, seenAt: row.seenAt.toISOString(), unseenCount: await this.unseen(u) };
  }
}
