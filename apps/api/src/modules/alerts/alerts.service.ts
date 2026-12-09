import { Inject, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import type { Alert as DashboardAlert, AlertAnalysisDto, AlertDto, AlertListResponse, AlertSummary, DashboardData, RootCauseInput, Severity } from '@dt/shared';
import { formatVi } from '../../ai/rule-based-root-cause-analyzer';
import { ROOT_CAUSE_ANALYZER, type RootCauseAnalyzer } from '../../ai/root-cause-analyzer';
import type { AuthUser } from '../../common/decorators';
import { appError } from '../../core/errors';
import { envelope } from '../../core/pagination';
import { TenantCrudService } from '../../core/tenant-crud.service';
import { AlertAnalysis } from '../../database/entities/alert-analysis.entity';
import { Alert } from '../../database/entities/alert.entity';
import { Device } from '../../database/entities/device.entity';
import { Site } from '../../database/entities/site.entity';
import { lockOwned } from '../../database/lock-owned';
import { Clock } from '../telemetry/telemetry.clock';
import { AlertEvidenceService } from './alert-evidence.service';
import { coverageOf, deviceCodeOf, toAlertDto, toAnalysisDto, windowOf } from './alert-mapper';
import type { ListAlertsQuery } from './alerts.dto';

const NOT_FOUND = 'Không tìm thấy cảnh báo';
/** Alerts of a soft-deleted site are hidden everywhere (list, KPI, dashboard, detail). */
const SITE_ACTIVE = 'a.site_id IN (SELECT s.id FROM sites s WHERE s.organization_id = a.organization_id AND s.deleted_at IS NULL)';

@Injectable()
export class AlertsService extends TenantCrudService<Alert> {
  protected readonly notFoundMessage = NOT_FOUND;
  protected readonly alias = 'a';

  constructor(
    @InjectRepository(Alert) repo: Repository<Alert>, private readonly ds: DataSource, private readonly clock: Clock,
    private readonly evidence: AlertEvidenceService, @Inject(ROOT_CAUSE_ANALYZER) private readonly analyzer: RootCauseAnalyzer,
  ) { super(repo); }

  async list(u: AuthUser, q: ListAlertsQuery): Promise<AlertListResponse> {
    const { rows, total, page, pageSize } = await this.queryOwned(u, (qb) => {
      qb.where(SITE_ACTIVE);
      if (q.siteId) qb.andWhere('a.site_id = :siteId', { siteId: q.siteId });
      if (q.type) qb.andWhere('a.type = :type', { type: q.type });
      if (q.severity) qb.andWhere('a.severity = :severity', { severity: q.severity });
      if (q.status) qb.andWhere('a.status = :status', { status: q.status });
      if (q.from) qb.andWhere('a.detected_at >= :from', { from: new Date(q.from) });
      if (q.to) qb.andWhere('a.detected_at < :to', { to: new Date(q.to) });
    }).getPage({ ...q, pageSize: q.pageSize ?? 8 }, { sortable: { detectedAt: 'a.detected_at', dropPercent: 'a.drop_pct', createdAt: 'a.created_at' }, defaultSort: 'detectedAt', defaultOrder: 'desc', defaultPageSize: 8 });
    return { ...envelope(await this.toDtos(u.organizationId, rows), total, page, pageSize), summary: await this.summary(u) };
  }

  async summary(u: Pick<AuthUser, 'organizationId'>): Promise<AlertSummary> {
    const rows = await this.queryOwned(u, (qb) => qb.select('a.severity', 'severity').addSelect('COUNT(*)', 'n').where(`a.status = 'mo' AND ${SITE_ACTIVE}`).groupBy('a.severity')).getRawMany<{ severity: Severity; n: string }>();
    const bySeverity: Record<Severity, number> = { cao: 0, trung_binh: 0, thap: 0 };
    for (const r of rows) bySeverity[r.severity] = Number(r.n);
    const open = bySeverity.cao + bySeverity.trung_binh + bySeverity.thap;
    return { total: await this.queryOwned(u, (qb) => qb.where(SITE_ACTIVE)).getCount(), open, bySeverity };
  }

  /** The alert of the caller's org whose site still exists, else 404. */
  private async visible(u: AuthUser, id: string): Promise<Alert> {
    const a = await this.findOwned(u, id);
    if (!(await this.queryOwned(u, (qb) => qb.where('a.id = :id AND ' + SITE_ACTIVE, { id: a.id })).getCount())) throw appError('NOT_FOUND', NOT_FOUND);
    return a;
  }

  async get(u: AuthUser, id: string): Promise<AlertDto> {
    const a = await this.visible(u, id);
    return (await this.toDtos(u.organizationId, [a]))[0];
  }

  async markSeen(u: AuthUser, id: string, seen: boolean): Promise<AlertDto> {
    await this.visible(u, id);
    const a = await this.updateOwned(u, id, { seenAt: seen ? this.clock.now() : null, seenBy: seen ? u.userId : null });
    return (await this.toDtos(u.organizationId, [a]))[0];
  }

  /** Runs the analyzer over the alert's measured evidence and persists it as the NEXT version (older versions stay). */
  async analyze(u: AuthUser, id: string): Promise<AlertAnalysisDto> {
    const alert = await this.visible(u, id);
    const [site, device] = await Promise.all([
      this.ds.getRepository(Site).findOne({ where: { id: alert.siteId, organizationId: u.organizationId } }),
      this.ds.getRepository(Device).findOne({ where: { id: alert.deviceId, organizationId: u.organizationId }, withDeleted: true }),
    ]);
    if (!site || !device) throw appError('NOT_FOUND', NOT_FOUND);
    const window = windowOf(String(alert.windowDate).slice(0, 10), alert.windowEnd);
    const input: RootCauseInput = {
      alertId: alert.id, alertType: alert.type, site: { name: site.name, slug: site.slug }, device: { code: deviceCodeOf(device.serial), model: device.model },
      window, coverage: coverageOf(alert), measurements: await this.evidence.collect(alert),
    };
    const result = await this.analyzer.analyze(input);
    const saved = await this.ds.transaction(async (m) => {
      await lockOwned(m, Alert, alert.id, u.organizationId, NOT_FOUND); // serialises version numbering per alert
      const last = await m.getRepository(AlertAnalysis).createQueryBuilder('x').select('MAX(x.version)', 'v').where('x.organization_id = :o AND x.alert_id = :a', { o: u.organizationId, a: alert.id }).getRawOne<{ v: string | null }>();
      return m.getRepository(AlertAnalysis).save(m.getRepository(AlertAnalysis).create({
        organizationId: u.organizationId, alertId: alert.id, version: Number(last?.v ?? 0) + 1, causeCode: result.causeCode, cause: result.cause,
        confidence: result.confidence.toFixed(3), evidence: result.evidence, explanation: result.explanation, recommendations: result.recommendations,
        window, coverage: input.coverage, analyzerVersion: result.analyzerVersion, simulated: true, createdBy: u.userId, updatedBy: u.userId,
      }));
    });
    return toAnalysisDto(saved);
  }

  async listAnalyses(u: AuthUser, alertId: string): Promise<AlertAnalysisDto[]> {
    await this.visible(u, alertId);
    const rows = await this.ds.getRepository(AlertAnalysis).find({ where: { organizationId: u.organizationId, alertId }, order: { version: 'DESC' } });
    return rows.map(toAnalysisDto);
  }

  async getAnalysis(u: AuthUser, alertId: string, analysisId: string): Promise<AlertAnalysisDto> {
    await this.visible(u, alertId);
    const row = /^\d{1,20}$/.test(analysisId) ? await this.ds.getRepository(AlertAnalysis).findOne({ where: { id: analysisId, alertId, organizationId: u.organizationId } }) : null;
    if (!row) throw appError('NOT_FOUND', 'Không tìm thấy phân tích');
    return toAnalysisDto(row);
  }

  /** Names + latest analysis for a page of alerts (org-scoped lookups, no joins). */
  async toDtos(org: string, rows: Alert[]): Promise<AlertDto[]> {
    if (!rows.length) return [];
    const sites = await this.ds.getRepository(Site).find({ where: rows.map((r) => ({ id: r.siteId, organizationId: org })), select: { id: true, name: true, slug: true }, withDeleted: true });
    const devices = await this.ds.getRepository(Device).find({ where: rows.map((r) => ({ id: r.deviceId, organizationId: org })), select: { id: true, serial: true }, withDeleted: true });
    const latest = await this.ds.query(
      'SELECT x.`alert_id` AS a, x.`id` AS id, x.`version` AS v FROM `alert_analyses` x JOIN (SELECT `alert_id`, MAX(`version`) AS v FROM `alert_analyses` WHERE `organization_id` = ? AND `alert_id` IN (?) AND `deleted_at` IS NULL GROUP BY `alert_id`) m ON m.`alert_id` = x.`alert_id` AND m.v = x.`version` WHERE x.`organization_id` = ?',
      [org, rows.map((r) => r.id), org],
    ) as { a: string; id: string; v: number }[];
    return rows.map((r) => {
      const s = sites.find((x) => x.id === r.siteId);
      const d = devices.find((x) => x.id === r.deviceId);
      const l = latest.find((x) => String(x.a) === r.id);
      return toAlertDto(r, { siteName: s?.name ?? null, siteSlug: s?.slug ?? null, deviceCode: d ? deviceCodeOf(d.serial) : null, latestAnalysisId: l ? String(l.id) : null, latestAnalysisVersion: l ? Number(l.v) : null });
    });
  }

  /** Real dashboard parts: the 4 latest alerts, open-incident KPI and the AI hint of the most severe open alert that has an analysis (null when none). */
  async dashboard(org: string): Promise<{ openIncidents: number; recentAlerts: (DashboardAlert & { plantName?: string; plantSlug?: string })[]; aiSuggestion: DashboardData['aiSuggestion'] }> {
    const u = { organizationId: org };
    const [recent, summary] = await Promise.all([
      this.queryOwned(u, (qb) => qb.where(SITE_ACTIVE).orderBy('a.detected_at', 'DESC').addOrderBy('a.id', 'DESC').limit(4)).getMany(),
      this.summary(u),
    ]);
    const recentAlerts = (await this.toDtos(org, recent)).map((a) => ({
      id: a.id, plantId: a.siteId, severity: a.severity, title: a.title, description: a.description, occurredAt: a.detectedAt, status: a.status,
      inverterCode: a.deviceCode ?? undefined, siteId: a.siteId, fixtureKey: a.fixtureKey, dropPercent: a.dropPercent, simulated: true, plantName: a.siteName ?? undefined, plantSlug: a.siteSlug ?? undefined,
    }));
    const pick = (await this.queryOwned(u, (qb) => qb
      .where(`a.status = 'mo' AND ${SITE_ACTIVE} AND EXISTS (SELECT 1 FROM alert_analyses x WHERE x.alert_id = a.id AND x.organization_id = a.organization_id AND x.deleted_at IS NULL)`)
      .orderBy("FIELD(a.severity, 'cao', 'trung_binh', 'thap')").addOrderBy('a.detected_at', 'DESC').addOrderBy('a.id', 'DESC').limit(1)).getMany())[0];
    let aiSuggestion: DashboardData['aiSuggestion'] = null;
    if (pick) {
      const [dto] = await this.toDtos(org, [pick]);
      const an = await this.ds.getRepository(AlertAnalysis).findOne({ where: { organizationId: org, alertId: pick.id }, order: { version: 'DESC' } });
      if (an) {
        aiSuggestion = {
          alertId: dto.id, siteId: dto.siteId, analysisId: an.id, fixtureKey: dto.fixtureKey,
          headline: `Công trình ${dto.siteName ?? ''} đang có dấu hiệu giảm hiệu suất.`.replace('  ', ' '),
          detail: `Sản lượng ${dto.deviceCode ?? 'inverter'} thấp hơn ${formatVi(dto.dropPercent, 1)} % so với mức trung bình 7 ngày. Nguyên nhân khả dĩ: ${an.cause}.`,
          recommendation: an.recommendations[0]?.text ?? '',
        };
      }
    }
    return { openIncidents: summary.open, recentAlerts, aiSuggestion };
  }
}
