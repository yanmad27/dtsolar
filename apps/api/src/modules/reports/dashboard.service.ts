import { Injectable } from '@nestjs/common';
import type { DashboardData } from '@dt/shared';
import type { AuthUser } from '../../common/decorators';
import { DemoService } from '../../demo/demo.service';

const DEMO_ORG = 'DTSOLAR';

/**
 * Tenant dashboard. Customers/sites/telemetry/alerts tables do not exist yet (D2-D5), so every real
 * org gets honest zeros. TRANSITIONAL: the is_demo DTSOLAR org alone keeps the simulated in-memory demo data
 * until its seed moves into MySQL; remove the branch then.
 */
@Injectable()
export class DashboardService {
  constructor(private readonly demo: DemoService) {}

  get(u: AuthUser): DashboardData {
    if (u.isDemo && u.organizationCode === DEMO_ORG) return this.demo.dashboard(u);
    return {
      today: new Date().toISOString().slice(0, 10),
      simulated: false,
      kpis: { customers: 0, plants: 0, capacityMwp: 0, openIncidents: 0 },
      production: [],
      totalEnergyMwh: 0,
      plantStatus: { hoat_dong: 0, giam_hieu_suat: 0, su_co: 0 },
      recentAlerts: [],
      aiSuggestion: null,
    };
  }
}
