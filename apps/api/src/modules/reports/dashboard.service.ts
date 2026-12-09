import { Injectable } from '@nestjs/common';
import type { DashboardData } from '@dt/shared';
import type { AuthUser } from '../../common/decorators';
import { CustomersService } from '../customers/customers.service';
import { SitesService } from '../sites/sites.service';
import { DemoService } from '../../demo/demo.service';

const DEMO_ORG = 'DTSOLAR';

/**
 * Tenant dashboard. Customers and sites (count, capacity, status) are real MySQL rows for every org (D2/D3a);
 * telemetry/alerts tables do not exist yet (D4-D5), so a real org gets honest zeros for those. TRANSITIONAL: the
 * is_demo DTSOLAR org alone keeps the simulated in-memory production/alerts until they move into MySQL.
 */
@Injectable()
export class DashboardService {
  constructor(private readonly demo: DemoService, private readonly customers: CustomersService, private readonly sites: SitesService) {}

  async get(u: AuthUser): Promise<DashboardData> {
    const [customers, sites] = await Promise.all([this.customers.count(u.organizationId), this.sites.summary(u)]);
    const plantStatus = { hoat_dong: sites.byStatus.dang_hoat_dong, giam_hieu_suat: sites.byStatus.giam_hieu_suat, su_co: sites.byStatus.su_co };
    const kpis = { customers, plants: sites.total, capacityMwp: sites.capacityMwp, openIncidents: 0 };
    if (u.isDemo && u.organizationCode === DEMO_ORG) {
      const { openIncidents, aiSuggestion: ai, ...d } = this.demo.dashboard(u);
      const { siteSlug, ...hint } = ai;
      const siteId = await this.sites.idBySlug(u, siteSlug); // never a slug: the real decimal id or no hint at all
      return { ...d, kpis: { ...kpis, openIncidents }, plantStatus, aiSuggestion: siteId ? { ...hint, siteId } : null };
    }
    return {
      today: new Date().toISOString().slice(0, 10),
      simulated: false,
      kpis,
      production: [],
      totalEnergyMwh: 0,
      plantStatus,
      recentAlerts: [],
      aiSuggestion: null,
    };
  }
}
