import { IsIn, IsNumber, IsOptional, IsString, Matches, Max, MaxLength, Min, MinLength } from 'class-validator';
import { CONNECTOR_VENDORS, DEVICE_STATUSES, DEVICE_TYPES, type ConnectorVendor, type DeviceStatus, type DeviceType } from '@dt/shared';
import { blankToNull, notNull, trim } from '../../core/validators';

const typeMsg = 'Loại thiết bị không hợp lệ';
const vendorMsg = 'Nhà cung cấp không hợp lệ';
const statusMsg = 'Trạng thái thiết bị không hợp lệ';
const SERIAL_RE = /^[A-Za-z0-9._\-/]{1,100}$/;
const serialMsg = 'Số serial chỉ gồm chữ, số, . _ - / (tối đa 100 ký tự)';

class DeviceOptional {
  @IsOptional() @blankToNull() @IsString() @MaxLength(100, { message: 'Model tối đa 100 ký tự' }) model?: string | null;
  @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }, { message: 'Công suất định mức không hợp lệ' }) @Min(0, { message: 'Công suất định mức không hợp lệ' }) @Max(99999999, { message: 'Công suất định mức quá lớn' })
  ratedKw?: number | null;
}

export class CreateDeviceDto extends DeviceOptional {
  @IsIn(DEVICE_TYPES as unknown as string[], { message: typeMsg }) type: DeviceType;
  @IsIn(CONNECTOR_VENDORS as unknown as string[], { message: vendorMsg }) vendor: ConnectorVendor;
  @IsOptional() @IsIn(DEVICE_STATUSES as unknown as string[], { message: statusMsg }) status?: DeviceStatus;
  @trim() @IsString({ message: 'Số serial là bắt buộc' }) @MinLength(1, { message: 'Số serial là bắt buộc' }) @Matches(SERIAL_RE, { message: serialMsg })
  serial: string;
}

export class UpdateDeviceDto extends DeviceOptional {
  @notNull() @IsIn(DEVICE_TYPES as unknown as string[], { message: typeMsg }) type?: DeviceType;
  @notNull() @IsIn(CONNECTOR_VENDORS as unknown as string[], { message: vendorMsg }) vendor?: ConnectorVendor;
  @notNull() @IsIn(DEVICE_STATUSES as unknown as string[], { message: statusMsg }) status?: DeviceStatus;
  @notNull() @trim() @IsString() @MinLength(1, { message: 'Số serial không được để trống' }) @Matches(SERIAL_RE, { message: serialMsg })
  serial?: string;
}
