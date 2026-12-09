import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import type { MeasurementInput } from '@dt/shared';
import { appError } from '../../core/errors';
import type { Alert } from '../../database/entities/alert.entity';
import { Device } from '../../database/entities/device.entity';
import { SLOT_HOURS, addDays, localDayStart, sqlDateTime } from '../telemetry/time';
import { SIM_TRAILING_DAYS } from '../telemetry/sim-model';
import { inverterTrailingComparison } from '../telemetry/trailing-comparison';
import { AlertDetectionService } from './alert-detection.service';
import { round } from './alert-mapper';
import { measureSeries, type SeriesPoint } from './measurements';

/**
 * Collects the measured evidence of one alert from stored telemetry over the alert's own window (same day, same elapsed
 * slots, same trailing baseline). The alert's stored numbers are the primary series; peers, irradiation and inverter
 * temperature are measured here. Reads are bracketed by the generation-state check (before AND after, same revision, both ready).
 */
@Injectable()
export class AlertEvidenceService {
  constructor(private readonly ds: DataSource, private readonly detection: AlertDetectionService) {}

  async collect(alert: Alert): Promise<MeasurementInput[]> {
    const org = alert.organizationId;
    const date = String(alert.windowDate).slice(0, 10);
    const end = alert.windowEnd;
    const m = this.ds.manager;
    const before = await this.detection.state(m, org, alert.siteId);
    if (!before.ready) throw appError('CONFLICT', 'Dữ liệu mô phỏng đang được tạo lại, vui lòng thử lại sau ít phút');
    // Energy is the alert's stored snapshot; peers/irradiation/temperature are read live: both must belong to the same simulation revision.
    if (before.revision !== alert.simRevision) throw appError('CONFLICT', 'Dữ liệu mô phỏng đã được tạo lại sau lần phát hiện này. Vui lòng chạy phát hiện lại rồi phân tích.');
    const energy: MeasurementInput = {
      key: 'inverter_energy', baseline: Number(alert.baselineValue), current: Number(alert.currentValue), unit: alert.unit,
      coveragePct: alert.expectedSlots > 0 ? round((alert.currentSlots / alert.expectedSlots) * 100, 1) : 0,
    };
    const out: MeasurementInput[] = [energy];

    const peers = await this.ds.getRepository(Device).find({ where: { organizationId: org, siteId: alert.siteId, type: 'inverter' }, select: { id: true } });
    const cmps = [];
    for (const p of peers.filter((d) => d.id !== alert.deviceId)) {
      const c = await inverterTrailingComparison(m, org, p.id, date, end);
      if (c.status === 'ok') cmps.push(c);
    }
    if (cmps.length) {
      out.push({
        key: 'peer_energy', unit: 'kWh', samples: cmps.length,
        baseline: round(cmps.reduce((t, c) => t + c.trailingAvgKwh, 0) / cmps.length, 3), current: round(cmps.reduce((t, c) => t + c.currentKwh, 0) / cmps.length, 3),
        coveragePct: round((cmps.reduce((t, c) => t + c.currentSlots / c.expectedSlots, 0) / cmps.length) * 100, 1),
      });
    }

    const from = sqlDateTime(localDayStart(addDays(date, -SIM_TRAILING_DAYS)));
    const to = sqlDateTime(new Date(localDayStart(date).getTime() + 86_400_000));
    const wx: { t: Date; v: string }[] = await m.query('SELECT `recorded_at` AS t, `irradiance_wm2` AS v FROM `site_weather_samples` WHERE `organization_id` = ? AND `site_id` = ? AND `recorded_at` >= ? AND `recorded_at` < ? ORDER BY `recorded_at`', [org, alert.siteId, from, to]);
    const irr = measureSeries(wx.map((r): SeriesPoint => ({ at: new Date(r.t), v: (Number(r.v) * SLOT_HOURS) / 1000 })), date, end, 'sum');
    if (irr) out.push({ key: 'irradiation', baseline: round(irr.baseline, 3), current: round(irr.current, 3), unit: 'kWh/m²', coveragePct: irr.coveragePct });

    const tp: { t: Date; v: string }[] = await m.query('SELECT `recorded_at` AS t, `temperature_c` AS v FROM `telemetry_samples` WHERE `organization_id` = ? AND `device_id` = ? AND `temperature_c` IS NOT NULL AND `recorded_at` >= ? AND `recorded_at` < ? ORDER BY `recorded_at`', [org, alert.deviceId, from, to]);
    const temp = measureSeries(tp.map((r): SeriesPoint => ({ at: new Date(r.t), v: Number(r.v) })), date, end, 'mean');
    if (temp) out.push({ key: 'inverter_temperature', baseline: round(temp.baseline, 2), current: round(temp.current, 2), unit: '°C', coveragePct: temp.coveragePct });

    const after = await this.detection.state(m, org, alert.siteId);
    if (!before.ready || !after.ready || before.revision !== after.revision) throw appError('CONFLICT', 'Dữ liệu mô phỏng đang được tạo lại, vui lòng thử lại sau ít phút');
    return out;
  }
}
