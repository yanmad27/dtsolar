import type { ConnectorVendor, DeviceType, SiteLifecycleStage, SiteStatus } from '@dt/shared';
import type { DataSource } from 'typeorm';
import { Customer } from '../entities/customer.entity';
import { Device } from '../entities/device.entity';
import { Site } from '../entities/site.entity';
import { generateSite } from '../../modules/telemetry/telemetry.generator';
import { addDays, localDateOf } from '../../modules/telemetry/time';

/** [slug, name, customer index (1-based, KH-000n), kWp, status, vendor, province, lat, lng, stage, station id] */
type SiteDef = [string, string, number, number, SiteStatus, ConnectorVendor, string, number, number, SiteLifecycleStage, string];

// The 10 demo plants of the former in-memory seed, now real `sites`. Vendors map onto the four mocked connectors.
export const DTSOLAR_SITES: SiteDef[] = [
  ['long-an-1', 'NM ĐMT Long An 1', 1, 5200, 'giam_hieu_suat', 'huawei_fusionsolar', 'Long An', 10.6956, 106.2431, 'bao_tri', 'NE=33554432'],
  ['long-an-2', 'NM ĐMT Long An 2', 1, 3800, 'dang_hoat_dong', 'huawei_fusionsolar', 'Long An', 10.5352, 106.4134, 'van_hanh', 'NE=33554433'],
  ['binh-duong-kho-lanh', 'Kho lạnh Bình Dương', 2, 1200, 'giam_hieu_suat', 'sungrow', 'Bình Dương', 10.9804, 106.6519, 'van_hanh', 'PS-1001'],
  ['can-tho', 'Nhà máy Cần Thơ', 3, 2400, 'giam_hieu_suat', 'huawei_fusionsolar', 'Cần Thơ', 10.0452, 105.7469, 'van_hanh', 'NE=33554434'],
  ['tay-ninh', 'Trang trại Tây Ninh', 4, 1800, 'dang_hoat_dong', 'deye', 'Tây Ninh', 11.3100, 106.0983, 'van_hanh', 'DY-2001'],
  ['dong-nai-det-may', 'Nhà xưởng Dệt may Đồng Nai', 5, 2100, 'dang_hoat_dong', 'sungrow', 'Đồng Nai', 10.9447, 106.8243, 'van_hanh', 'PS-1002'],
  ['binh-thuan-vlxd', 'Nhà máy VLXD Bình Thuận', 6, 6400, 'dang_hoat_dong', 'huawei_fusionsolar', 'Bình Thuận', 10.9289, 108.1021, 'van_hanh', 'NE=33554435'],
  ['ba-ria-gom-su', 'Xưởng Gốm sứ Bà Rịa', 7, 950, 'su_co', 'growatt', 'Bà Rịa - Vũng Tàu', 10.4963, 107.1684, 'bao_tri', 'GW-3001'],
  ['kcn-da-nang', 'KCN Đà Nẵng - Giai đoạn 1', 8, 3100, 'dang_hoat_dong', 'growatt', 'Đà Nẵng', 16.0544, 108.2022, 'van_hanh', 'GW-3002'],
  ['tay-ninh-2', 'Trang trại Tây Ninh 2', 4, 1500, 'dang_hoat_dong', 'deye', 'Tây Ninh', 11.3254, 106.1097, 'van_hanh', 'DY-2002'],
];

const MODELS: Record<ConnectorVendor, string> = {
  huawei_fusionsolar: 'SUN2000-100KTL', growatt: 'MAX 100KTL3 LV', deye: 'SUN-100K-G', sungrow: 'SG110CX',
};
const STATION_KEY: Record<ConnectorVendor, string> = { huawei_fusionsolar: 'stationCode', growatt: 'plantId', deye: 'stationId', sungrow: 'psId' };

/**
 * Idempotent and repairing. Per demo plant, in ONE transaction:
 *  - soft-deleted customer or soft-deleted site -> skipped entirely (never resurrected);
 *  - missing site -> inserted; existing active site -> left untouched (user edits are kept);
 *  - every demo device whose serial has no row at all (soft-deleted rows count as present) is inserted, so a partly
 *    seeded plant is completed on rerun without touching or resurrecting anything that exists.
 */
export async function seedDtsolarSites(ds: DataSource, organizationId: string): Promise<void> {
  const audit = { organizationId, createdBy: null, updatedBy: null };
  for (const [slug, name, ci, kwp, status, vendor, province, lat, lng, stage, station] of DTSOLAR_SITES) {
    await ds.transaction(async (m) => {
      const customer = await m.findOne(Customer, { where: { organizationId, code: `KH-${String(ci).padStart(4, '0')}` } }); // active only
      if (!customer) return;
      let site = await m.findOne(Site, { where: { organizationId, slug }, withDeleted: true });
      if (site?.deletedAt) return;
      site ??= await m.save(m.create(Site, {
        ...audit, customerId: customer.id, name, slug, code: `CT-${slug.toUpperCase()}`.slice(0, 30), province,
        address: `${province}, Việt Nam`, latitude: String(lat), longitude: String(lng), capacityKwp: String(kwp),
        commissioningDate: '2025-06-01', lifecycleStage: stage, status, connectorVendor: vendor, connectorConfig: { [STATION_KEY[vendor]]: station },
      }));
      const n = Math.max(2, Math.min(4, Math.round(kwp / 1500)));
      const rows: [DeviceType, string, number | null, 'online' | 'offline' | 'warning'][] = [];
      for (let k = 1; k <= n; k++) {
        rows.push(['inverter', `INV-0${k}`, Math.round((kwp / n) * 10) / 10,
          status === 'su_co' ? 'offline' : slug === 'long-an-1' && k === 2 ? 'warning' : 'online']);
      }
      rows.push(['datalogger', 'DL-01', null, status === 'su_co' ? 'offline' : 'online']);
      for (const [type, suffix, ratedKw, dStatus] of rows) {
        const serial = `${slug.toUpperCase()}-${suffix}`;
        if (await m.findOne(Device, { where: { organizationId, serial }, withDeleted: true })) continue;
        await m.save(m.create(Device, {
          ...audit, siteId: site.id, type, vendor, model: type === 'inverter' ? MODELS[vendor] : 'SmartLogger', serial,
          ratedKw: ratedKw === null ? null : String(ratedKw), status: dStatus,
        }));
      }
    });
  }
}

/** long-an-1 reproduces the demo fixture drop (-18,7 %, INV-02); every other site uses the default scenario (-18 %). */
export const FIXTURE_DROP_PERCENT: Record<string, number> = { 'long-an-1': 18.7 };

/**
 * Simulated telemetry for every active DTSOLAR site (same generator as the worker/endpoint, org id from the seed
 * context). First run: full history (30 d samples, 365 d daily). Reruns only top up the last 2 local days: identical
 * values, unchanged row counts. Re-arm the drop scenario on another day with `POST /sites/:id/telemetry/simulate`.
 */
export async function seedDtsolarTelemetry(ds: DataSource, organizationId: string, now = new Date()): Promise<void> {
  const sites = await ds.getRepository(Site).find({ where: { organizationId }, select: { id: true, slug: true }, order: { id: 'ASC' } });
  for (const s of sites) {
    const done = Number((await ds.query('SELECT COUNT(*) AS n FROM `telemetry_daily` WHERE `site_id` = ?', [s.id]))[0].n) > 0;
    const fromDate = done ? addDays(localDateOf(now), -1) : undefined;
    const dropPercent = FIXTURE_DROP_PERCENT[s.slug];
    await ds.transaction((m) => generateSite(m, organizationId, s.id, { now, fromDate }, { profile: 'output_drop', dropPercent }));
  }
}
