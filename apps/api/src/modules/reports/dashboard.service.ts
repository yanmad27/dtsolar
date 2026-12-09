import { Injectable } from '@nestjs/common';
import type { DashboardData } from '@dt/shared';
import type { AuthUser } from '../../common/decorators';
import { CustomersService } from '../customers/customers.service';
import { DemoService } from '../../demo/demo.service';

const DEMO_ORG = 'DTSOLAR';

/**
 * Tenant dashboard. Customers are real (D2); sites/telemetry/alerts tables do not exist yet (D3-D5), so every real
 * org gets honest zeros. TRANSITIONAL: the is_demo DTSOLAR org alone keeps the simulated in-memory demo data
 * until its seed moves into MySQL; remove the branch then.
 */
@Injectable()
export class DashboardService {
  constructor(private readonly demo: DemoService, private readonly customers: CustomersService) {}

  async get(u: AuthUser): Promise<DashboardData> {
    const customers = await this.customers.count(u.organizationId); // real rows for every org
    if (u.isDemo && u.organizationCode === DEMO_ORG) {
      const d = this.demo.dashboard(u);
      return { ...d, kpis: { ...d.kpis, customers } };
    }
    return {
      today: new Date().toISOString().slice(0, 10),
      simulated: false,
      kpis: { customers, plants: 0, capacityMwp: 0, openIncidents: 0 },
      production: [],
      totalEnergyMwh: 0,
      plantStatus: { hoat_dong: 0, giam_hieu_suat: 0, su_co: 0 },
      recentAlerts: [],
      aiSuggestion: null,
    };
  }
}
