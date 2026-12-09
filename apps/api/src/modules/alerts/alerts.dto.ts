import { IsBoolean, IsDateString, IsIn, IsOptional } from 'class-validator';
import { ALERT_SEVERITIES, ALERT_STATUSES, ALERT_TYPES, type AlertStatus, type AlertType, type Severity } from '@dt/shared';
import { PageQuery } from '../../core/pagination';
import { IsDecimalId } from '../../core/validators';

export class ListAlertsQuery extends PageQuery {
  @IsOptional() @IsDecimalId('Mã công trình không hợp lệ') siteId?: string;
  @IsOptional() @IsIn(ALERT_TYPES as unknown as string[], { message: 'Loại cảnh báo không hợp lệ' }) type?: AlertType;
  @IsOptional() @IsIn(ALERT_SEVERITIES as unknown as string[], { message: 'Mức độ không hợp lệ' }) severity?: Severity;
  @IsOptional() @IsIn(ALERT_STATUSES as unknown as string[], { message: 'Trạng thái không hợp lệ' }) status?: AlertStatus;
  /** Detected at or after (ISO date or date-time). */
  @IsOptional() @IsDateString({ strict: true }, { message: 'Thời gian bắt đầu không hợp lệ' }) from?: string;
  /** Detected before (ISO date or date-time). */
  @IsOptional() @IsDateString({ strict: true }, { message: 'Thời gian kết thúc không hợp lệ' }) to?: string;
}

export class UpdateAlertDto {
  @IsBoolean({ message: 'Trường seen phải là true hoặc false' }) seen: boolean;
}
