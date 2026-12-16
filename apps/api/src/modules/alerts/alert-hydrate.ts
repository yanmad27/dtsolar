import type { DataSource } from 'typeorm';
import type { AlertDto } from '@dt/shared';
import type { Alert } from '../../database/entities/alert.entity';
import { Device } from '../../database/entities/device.entity';
import { Site } from '../../database/entities/site.entity';
import { inList } from '../../core/sql';
import { deviceCodeOf, toAlertDto } from './alert-mapper';

/** Names + latest analysis for alerts (org-scoped lookups, no joins). Shared by list/detail/dashboard AND the detect response. */
export async function hydrateAlerts(ds: DataSource, org: string, rows: Alert[]): Promise<AlertDto[]> {
  if (!rows.length) return [];
  const sites = await ds.getRepository(Site).find({ where: rows.map((r) => ({ id: r.siteId, organizationId: org })), select: { id: true, name: true, slug: true, telemetrySource: true }, withDeleted: true });
  const deviceRows = rows.filter((r) => r.deviceId !== null);
  const devices = !deviceRows.length ? [] : await ds.getRepository(Device).find({ where: deviceRows.map((r) => ({ id: r.deviceId as string, organizationId: org })), select: { id: true, serial: true }, withDeleted: true });
  const latest = await ds.query(
    `SELECT x.alert_id AS a, x.id AS id, x.version AS v FROM alert_analyses x JOIN (SELECT alert_id, MAX(version) AS v FROM alert_analyses WHERE organization_id = $1 AND ${inList('alert_id', 2)} AND deleted_at IS NULL GROUP BY alert_id) m ON m.alert_id = x.alert_id AND m.v = x.version WHERE x.organization_id = $1`,
    [org, rows.map((r) => r.id)],
  ) as { a: string; id: string; v: number }[];
  return rows.map((r) => {
    const s = sites.find((x) => x.id === r.siteId);
    const d = devices.find((x) => x.id === r.deviceId);
    const l = latest.find((x) => String(x.a) === r.id);
    return toAlertDto(r, { simulated: s?.telemetrySource !== 'vendor', siteName: s?.name ?? null, siteSlug: s?.slug ?? null, deviceCode: d ? deviceCodeOf(d.serial) : null, latestAnalysisId: l ? String(l.id) : null, latestAnalysisVersion: l ? Number(l.v) : null });
  });
}
