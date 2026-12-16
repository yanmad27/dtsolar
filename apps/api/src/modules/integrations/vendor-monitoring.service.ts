import { Injectable } from '@nestjs/common';
import { DataSource, In } from 'typeorm';
import type { MonitoringRange, SiteMonitoringDto, SiteDaySummaryDto, SiteDeviceDto, MonitoringInverter, ListResponse, MonitoringPoint } from '@dt/shared';
import { Site } from '../../database/entities/site.entity';
import { Device } from '../../database/entities/device.entity';
import { VendorConnection } from '../../database/entities/vendor-connection.entity';
import { VendorReading } from '../../database/entities/vendor-reading.entity';
import { addDays, localDateOf, localDayStart, localHHmm, sqlDateTime } from '../telemetry/time';
import { envelope, resolvePage, type PageQuery } from '../../core/pagination';

const nn = (v: unknown): number | null => v === null || v === undefined ? null : Number(v);
export interface VendorDay { day: string; energy: number | null }
interface Period { range: MonitoringRange; key: string; from: string; to: string }
const fresh = (r: VendorReading, at: Date) => at.getTime() - new Date(r.recordedAt).getTime() <= 20 * 60_000;
const sumKnown = (values: (number | null)[]): number | null => values.length && values.every((v) => v !== null) ? values.reduce<number>((a, b) => a + b!, 0) : null;

@Injectable()
export class VendorMonitoringService {
  constructor(private readonly ds: DataSource) {}

  private async connection(org: string, siteId: string): Promise<VendorConnection | null> {
    return this.ds.getRepository(VendorConnection).findOneBy({ organizationId: org, siteId });
  }
  /** One most recent snapshot per inverter per VN day; never sum cumulative snapshots. */
  async daily(org: string, from: string, to: string, siteId?: string): Promise<VendorDay[]> {
    const rows: { day: string; energy: string | null }[] = await this.ds.query(`
      SELECT day, CASE WHEN COUNT(energy) = COUNT(*) THEN SUM(energy) ELSE NULL END AS energy FROM (
        SELECT site_id, day, CASE WHEN COUNT(e) = COUNT(*) AND COUNT(*) = (
          SELECT COUNT(DISTINCT r2.device_id) FROM vendor_readings r2 JOIN devices d2 ON d2.id = r2.device_id AND d2.organization_id = r2.organization_id AND d2.deleted_at IS NULL
          WHERE r2.organization_id = $1 AND r2.connection_id = ranked.connection_id
        ) THEN SUM(e) ELSE NULL END AS energy FROM (
          SELECT r.connection_id, r.site_id, to_char(r.recorded_at + interval '7 hours', 'YYYY-MM-DD') AS day,
            NULLIF(r.metrics->>'energyTodayKwh', 'null')::numeric(20,4) AS e,
            ROW_NUMBER() OVER (PARTITION BY r.connection_id, r.device_id, (r.recorded_at + interval '7 hours')::date ORDER BY r.recorded_at DESC) /* PK (connection_id, device_id, recorded_at) makes recorded_at unique per partition */ AS rn
          FROM vendor_readings r JOIN vendor_connections c ON c.id = r.connection_id AND c.organization_id = r.organization_id AND c.deleted_at IS NULL
          JOIN sites s ON s.id = r.site_id AND s.organization_id = r.organization_id AND s.deleted_at IS NULL AND s.telemetry_source = 'vendor'
          JOIN devices d ON d.id = r.device_id AND d.organization_id = r.organization_id AND d.deleted_at IS NULL
          WHERE r.organization_id = $2 AND r.recorded_at >= $3 AND r.recorded_at < $4 AND r.recorded_at <= now()
          ${siteId ? 'AND r.site_id = $5' : ''}
        ) ranked WHERE rn = 1 GROUP BY connection_id, site_id, day
      ) sites GROUP BY day ORDER BY day`, [org, org, sqlDateTime(localDayStart(from)), sqlDateTime(localDayStart(addDays(to, 1))), ...(siteId ? [siteId] : [])]);
    return rows.map((r) => ({ day: r.day, energy: nn(r.energy) }));
  }

  async latest(org: string, siteId: string, at = new Date()): Promise<{ rows: VendorReading[]; devices: Device[]; connection: VendorConnection | null }> {
    const c = await this.connection(org, siteId);
    if (!c) return { rows: [], devices: [], connection: null };
    // TODO(#304 sub-PR 6): compile-only fix for the dropped vendor_readings.id; rework the raw SQL + lookup for PostgreSQL.
    const ids: { device_id: string; recorded_at: Date }[] = await this.ds.query(`SELECT r.device_id, r.recorded_at FROM vendor_readings r JOIN (
      SELECT device_id, MAX(recorded_at) AS t FROM vendor_readings WHERE organization_id = ? AND connection_id = ? AND recorded_at <= ? GROUP BY device_id
    ) l ON l.device_id = r.device_id AND l.t = r.recorded_at WHERE r.organization_id = ? AND r.connection_id = ?`, [org, c.id, sqlDateTime(at), org, c.id]);
    const rows = ids.length ? await this.ds.getRepository(VendorReading).findBy(ids.map((i) => ({ organizationId: org, connectionId: c.id, deviceId: String(i.device_id), recordedAt: i.recorded_at }))) : [];
    const devices = rows.length ? await this.ds.getRepository(Device).find({ where: { organizationId: org, siteId, id: In(rows.map((r) => r.deviceId)) }, order: { serial: 'ASC', id: 'ASC' } }) : [];
    return { rows: rows.filter((r) => devices.some((d) => d.id === r.deviceId)), devices, connection: c };
  }

  async get(org: string, site: Site, period: Period): Promise<SiteMonitoringDto> {
    const now = new Date(); const today = localDateOf(now);
    const { rows, devices, connection } = await this.latest(org, site.id, period.range === 'day' && period.key < today ? new Date(localDayStart(addDays(period.key, 1)).getTime() - 1000) : now);
    const daily = await this.daily(org, period.from, period.to, site.id);
    const inverters: MonitoringInverter[] = devices.map((d, i) => {
      const r = rows.find((v) => v.deviceId === d.id)!;
      const live = period.range !== 'day' || period.key === today;
      const available = connection?.enabled && r.status !== 'offline' && fresh(r, now) && live;
      return { deviceId: d.id, code: `INV-${String(i + 1).padStart(2, '0')}`, serial: d.serial, model: d.model, vendor: d.vendor,
        status: available ? r.status : 'offline', voltageV: available ? r.metrics.voltageV : null, currentA: available ? r.metrics.currentA : null,
        temperatureC: available ? r.metrics.temperatureC : null, powerKw: available ? r.metrics.powerKw : null,
        energyKwh: period.range === 'day' && localDateOf(new Date(r.recordedAt)) === period.key ? r.metrics.energyTodayKwh : null };
    });
    let points: MonitoringPoint[] = [];
    if (period.range === 'day' && connection) {
      const curve: { t: string; p: string | null }[] = await this.ds.query(`
        SELECT bucket AS t, CASE WHEN COUNT(p) = COUNT(*) AND COUNT(*) = ? THEN SUM(p) ELSE NULL END AS p FROM (
          SELECT FLOOR(UNIX_TIMESTAMP(r.recorded_at) / 300) * 300 AS bucket,
            CASE WHEN r.status = 'offline' THEN NULL ELSE CAST(NULLIF(JSON_UNQUOTE(JSON_EXTRACT(r.metrics, '$.powerKw')), 'null') AS DECIMAL(20,4)) END AS p,
            ROW_NUMBER() OVER (PARTITION BY r.device_id, FLOOR(UNIX_TIMESTAMP(r.recorded_at) / 300) ORDER BY r.recorded_at DESC, r.id DESC) AS rn
          FROM vendor_readings r JOIN devices d ON d.id = r.device_id AND d.organization_id = r.organization_id AND d.deleted_at IS NULL
          WHERE r.organization_id = ? AND r.connection_id = ? AND r.recorded_at >= ? AND r.recorded_at < ? AND r.recorded_at <= UTC_TIMESTAMP()
        ) ranked WHERE rn = 1 GROUP BY bucket ORDER BY bucket`, [devices.length, org, connection.id, sqlDateTime(localDayStart(period.key)), sqlDateTime(localDayStart(addDays(period.key, 1)))]);
      points = curve.map((r) => ({ at: new Date(Number(r.t) * 1000).toISOString(), label: localHHmm(new Date(Number(r.t) * 1000)), powerKw: nn(r.p), energyKwh: null, irradianceWm2: null, prPercent: null }));
    } else {
      const buckets = new Map<string, (number | null)[]>();
      for (const r of daily) { const key = period.range === 'year' ? `${r.day.slice(0, 7)}-01` : r.day; buckets.set(key, [...(buckets.get(key) ?? []), r.energy]); }
      points = [...buckets].map(([day, es]) => ({ at: localDayStart(day).toISOString(), label: period.range === 'year' ? `${day.slice(5, 7)}/${day.slice(0, 4)}` : `${day.slice(8, 10)}/${day.slice(5, 7)}`, powerKw: null, energyKwh: sumKnown(es), irradianceWm2: null, prPercent: null }));
    }
    const powers = points.flatMap((p) => p.powerKw === null ? [] : [p.powerKw]); const temps = inverters.flatMap((i) => i.temperatureC === null ? [] : [i.temperatureC]);
    return { simulated: false, timezone: 'UTC+7', range: period.range, date: period.key, today,
      source: { kind: connection?.mode === 'bridge' ? 'bridge' : 'vendor', lastSampleAt: connection?.lastSampleAt?.toISOString() ?? null, stale: !connection?.enabled || !connection.lastSampleAt || now.getTime() - connection.lastSampleAt.getTime() > 20 * 60_000 },
      site: { id: site.id, name: site.name, slug: site.slug, province: site.province, capacityKwp: Number(site.capacityKwp), connectorVendor: site.connectorVendor, status: site.status },
      kpis: { currentPowerKw: sumKnown(inverters.map((i) => i.powerKw)), peakPowerKw: powers.length ? Math.max(...powers) : null, energyKwh: sumKnown(daily.map((r) => r.energy)),
        energyChangePercent: null, prPercent: null, prChangePoints: null, inverterTempC: temps.length ? temps.reduce((a, b) => a + b, 0) / temps.length : null, inverterTempMaxC: temps.length ? Math.max(...temps) : null },
      points, weather: null, events: [], inverters, hasData: points.length > 0 || daily.length > 0, generating: false };
  }

  async summary(org: string, site: Site, day: string): Promise<SiteDaySummaryDto> {
    const d = await this.get(org, site, { range: 'day', key: day, from: day, to: day });
    const figure = (value: number | null) => ({ value, previous: null, delta: null, deltaPct: null, authored: false });
    return { simulated: false, source: d.source, timezone: 'UTC+7', date: day, previousDate: addDays(day, -1), today: d.today,
      from: localDayStart(day).toISOString(), to: localDayStart(addDays(day, 1)).toISOString(), site: d.site, capacityKwp: { value: Number(site.capacityKwp), authored: false },
      power: figure(d.kpis.currentPowerKw), energy: { ...figure(d.kpis.energyKwh), deltaLabel: 'Chưa có dữ liệu so sánh' },
      pr: { percent: null, previousPercent: null, deltaPoints: null, authored: false }, inverterTemp: { meanC: d.kpis.inverterTempC, maxC: d.kpis.inverterTempMaxC, authored: false },
      curve: { authored: false, compareDate: addDays(day, -1), totalKwh: d.kpis.energyKwh, deltaPct: null, points: d.points.flatMap((p) => p.powerKw === null ? [] : [{ at: p.at, label: p.label, powerKw: p.powerKw, prPercent: null }]) }, weather: null, hasData: d.hasData };
  }

  async devices(org: string, siteId: string, q: PageQuery): Promise<ListResponse<SiteDeviceDto>> {
    const { rows, devices, connection } = await this.latest(org, siteId);
    const { page, pageSize } = resolvePage(q); const now = new Date();
    return envelope(devices.slice((page - 1) * pageSize, page * pageSize).map((d, i) => {
      const r = rows.find((r) => r.deviceId === d.id)!; const live = connection?.enabled && fresh(r, now) && r.status !== 'offline';
      const code = `INV-${String((page - 1) * pageSize + i + 1).padStart(2, '0')}`;
      return { id: d.id, code, label: code, serial: d.serial, model: d.model, vendor: d.vendor, health: live ? r.status === 'warning' ? 'minor_warning' : 'healthy' : 'offline',
        voltageV: live ? r.metrics.voltageV : null, currentA: live ? r.metrics.currentA : null, temperatureC: live ? r.metrics.temperatureC : null, powerKw: live ? r.metrics.powerKw : null, sampleAt: r.recordedAt.toISOString() };
    }), devices.length, page, pageSize);
  }
}
