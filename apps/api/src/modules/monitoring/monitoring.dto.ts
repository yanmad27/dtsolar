import { IsIn, IsOptional, Matches } from 'class-validator';
import { MONITORING_RANGES, type MonitoringRange } from '@dt/shared';

export class MonitoringQuery {
  @IsIn(MONITORING_RANGES as unknown as string[], { message: 'range phải là day, month hoặc year' }) range: MonitoringRange;
  /** `yyyy-MM-dd` (day), `yyyy-MM` or `yyyy-MM-dd` (month), `yyyy` or longer (year); default today (UTC+7). Calendar validity is checked in the service. */
  @IsOptional() @Matches(/^\d{4}(-\d{2}(-\d{2})?)?$/, { message: 'Ngày không hợp lệ' }) date?: string;
}
