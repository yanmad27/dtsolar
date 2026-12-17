import { Injectable, Logger } from '@nestjs/common';
import { DataSource } from 'typeorm';
import type { DemoScenarioResetResult } from '@dt/shared';
import type { AuthUser } from '../../common/decorators';
import { appError } from '../../core/errors';
import { RealtimeEmitter } from '../../core/realtime';
import { Alert } from '../../database/entities/alert.entity';
import { Organization } from '../../database/entities/organization.entity';
import { FIXTURE_ALERT_KEY } from '../../database/seeds/dtsolar-alerts';
import { AlertsService } from '../alerts/alerts.service';

const NOT_FOUND = 'Không có kịch bản demo để đặt lại';

/**
 * Per-scenario demo reset (not the operator-level DEMO_RESET_TOKEN reset). Reopens the seeded alert `alert-la1-output-drop` of the caller's
 * own demo org (`organizations.is_demo`) after a completed run: `da_xu_ly` -> `mo`. Nothing is deleted. The completed ticket stays as history:
 * it already released its `open_alert_id` on completion, so a new ticket for the reopened alert is not blocked (docs/api-contract.md).
 */
@Injectable()
export class DemoScenarioService {
  private readonly log = new Logger(DemoScenarioService.name);
  constructor(private readonly ds: DataSource, private readonly alerts: AlertsService, private readonly realtime: RealtimeEmitter) {}

  async reset(u: AuthUser): Promise<DemoScenarioResetResult> {
    const out = await this.ds.transaction(async (m) => {
      const org = await m.getRepository(Organization).findOne({ where: { id: u.organizationId }, select: { id: true, isDemo: true } });
      if (!org?.isDemo) throw appError('NOT_FOUND', NOT_FOUND); // non-demo tenants never reach the scenario
      // The alert is addressed by its stable seed key (unique per org), never by recency; soft-deleted rows are invisible.
      const alert = await m.getRepository(Alert).createQueryBuilder('a').setLock('pessimistic_write')
        .where('a.organization_id = :org AND a.fixture_key = :key AND a.deleted_at IS NULL', { org: u.organizationId, key: FIXTURE_ALERT_KEY }).getOne();
      if (!alert) throw appError('NOT_FOUND', NOT_FOUND);
      if (alert.status === 'mo') return { alertId: alert.id, changed: false };
      await m.getRepository(Alert).update({ id: alert.id, organizationId: u.organizationId }, { status: 'mo', updatedBy: u.userId });
      return { alertId: alert.id, changed: true };
    });
    if (out.changed) {
      try {
        const a = await this.ds.getRepository(Alert).findOneByOrFail({ id: out.alertId, organizationId: u.organizationId });
        await this.realtime.emitToOrg(u.organizationId, 'alert.updated', { alert: (await this.alerts.toDtos(u.organizationId, [a]))[0] });
      } catch (e) { this.log.warn(`emit alert.updated failed: ${(e as Error).message}`); }
    }
    return { reset: out.changed, alertId: out.alertId, fixtureKey: FIXTURE_ALERT_KEY, alertStatus: 'mo' };
  }
}
