import { IsIn, IsOptional, Matches } from 'class-validator';
import { PageQuery } from '../../core/pagination';
import { MONITORING_RANGES, type MonitoringRange } from '@dt/shared';

export class MonitoringQuery {
  @IsIn(MONITORING_RANGES as unknown as string[], { message: 'range phải là day, month hoặc year' }) range: MonitoringRange;
  /** `yyyy-MM-dd` (day), `yyyy-MM` or `yyyy-MM-dd` (month), `yyyy` or longer (year); default today (UTC+7). Calendar validity is checked in the service. */
  @IsOptional() @Matches(/^\d{4}(-\d{2}(-\d{2})?)?$/, { message: 'Ngày không hợp lệ' }) date?: string;
}

const DAY_RE = /^\d{4}-\d{2}-\d{2}(T[\d:.]+(Z|[+-]\d{2}:?\d{2}))?$/;
/** Selected VN day(s): `date`, or `from`/`to` at VN midnight (`from` inclusive, `to` exclusive); default the org-now day. */
export class DayWindowQuery {
  @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'Ngày không hợp lệ' }) date?: string;
  @IsOptional() @Matches(DAY_RE, { message: 'Ngày bắt đầu không hợp lệ' }) from?: string;
  @IsOptional() @Matches(DAY_RE, { message: 'Ngày kết thúc không hợp lệ' }) to?: string;
}
export class SiteEventsQuery extends PageQuery {
  @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'Ngày không hợp lệ' }) date?: string;
  @IsOptional() @Matches(DAY_RE, { message: 'Ngày bắt đầu không hợp lệ' }) from?: string;
  @IsOptional() @Matches(DAY_RE, { message: 'Ngày kết thúc không hợp lệ' }) to?: string;
}
