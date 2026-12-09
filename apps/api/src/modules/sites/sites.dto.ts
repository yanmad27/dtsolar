import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsDateString, IsIn, IsInt, IsNumber, IsOptional, IsString, Matches, Max, MaxLength, Min, MinLength, ValidateIf, ValidateNested } from 'class-validator';
import {
  CONNECTOR_VENDORS, SIMULATION_PROFILES, SITE_CONNECTION_STATUSES, SITE_LIFECYCLE_STAGES, SITE_NOTES_MAX, SITE_STATUSES, SITE_SYSTEM_TYPES,
  type ConnectorConfig, type ConnectorVendor, type SimulationProfile, type SiteConnectionStatus, type SiteLifecycleStage, type SiteStatus, type SiteSystemType,
} from '@dt/shared';
import { PageQuery } from '../../core/pagination';
import { blankToNull, IsDecimalId, notNull, trim } from '../../core/validators';
import { IsConnectorConfig } from '../connectors/connector-config';
import { CreateDeviceDto } from '../devices/devices.dto';

const stageMsg = 'Giai đoạn vòng đời không hợp lệ';
const statusMsg = 'Trạng thái công trình không hợp lệ';
const vendorMsg = 'Nhà cung cấp không hợp lệ';
const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

class SiteOptional {
  @IsOptional() @blankToNull() @IsString() @Matches(/^[A-Za-z0-9._-]{1,30}$/, { message: 'Mã công trình chỉ gồm chữ, số, . _ - (tối đa 30 ký tự)' }) code?: string | null;
  @IsOptional() @blankToNull() @IsString() @MaxLength(300, { message: 'Địa chỉ tối đa 300 ký tự' }) address?: string | null;
  @IsOptional() @blankToNull() @IsString() @MaxLength(100, { message: 'Khu vực tối đa 100 ký tự' }) province?: string | null;
  @IsOptional() @IsNumber({ maxDecimalPlaces: 7 }, { message: 'Vĩ độ không hợp lệ' }) @Min(-90, { message: 'Vĩ độ không hợp lệ' }) @Max(90, { message: 'Vĩ độ không hợp lệ' }) latitude?: number | null;
  @IsOptional() @IsNumber({ maxDecimalPlaces: 7 }, { message: 'Kinh độ không hợp lệ' }) @Min(-180, { message: 'Kinh độ không hợp lệ' }) @Max(180, { message: 'Kinh độ không hợp lệ' }) longitude?: number | null;
  @IsOptional() @blankToNull() @IsDateString({ strict: true }, { message: 'Ngày vận hành không hợp lệ' }) commissioningDate?: string | null;
  @IsOptional() @IsIn(CONNECTOR_VENDORS as unknown as string[], { message: vendorMsg }) connectorVendor?: ConnectorVendor | null;
  @IsOptional() @IsConnectorConfig() connectorConfig?: ConnectorConfig | null;
  @IsOptional() @IsIn(SITE_SYSTEM_TYPES as unknown as string[], { message: 'Loại hệ thống không hợp lệ' }) systemType?: SiteSystemType | null;
  @IsOptional() @IsInt({ message: 'Số lượng inverter không hợp lệ' }) @Min(0, { message: 'Số lượng inverter không hợp lệ' }) @Max(10000, { message: 'Số lượng inverter không hợp lệ' }) inverterCount?: number | null;
  @IsOptional() @blankToNull() @IsString() @MaxLength(SITE_NOTES_MAX, { message: `Ghi chú tối đa ${SITE_NOTES_MAX} ký tự` }) notes?: string | null;
}

export class CreateSiteDto extends SiteOptional {
  @IsDecimalId('Mã khách hàng không hợp lệ') customerId: string;
  @trim() @IsString({ message: 'Tên công trình là bắt buộc' }) @MinLength(1, { message: 'Tên công trình là bắt buộc' }) @MaxLength(200, { message: 'Tên công trình tối đa 200 ký tự' }) name: string;
  @IsOptional() @trim() @IsString() @MaxLength(100) @Matches(SLUG_RE, { message: 'Slug chỉ gồm chữ thường, số và dấu gạch ngang' }) slug?: string;
  @ValidateIf((o: CreateSiteDto) => o.status !== 'ban_nhap' || o.capacityKwp !== undefined) @IsNumber({ maxDecimalPlaces: 2 }, { message: 'Công suất không hợp lệ' }) @Min(0, { message: 'Công suất không hợp lệ' }) @Max(9999999999, { message: 'Công suất quá lớn' }) capacityKwp?: number; // optional only for a draft
  @IsOptional() @IsIn(SITE_LIFECYCLE_STAGES as unknown as string[], { message: stageMsg }) lifecycleStage?: SiteLifecycleStage;
  @IsOptional() @IsIn(SITE_STATUSES as unknown as string[], { message: statusMsg }) status?: SiteStatus;
  @IsOptional() @IsIn(SITE_CONNECTION_STATUSES as unknown as string[], { message: 'Trạng thái kết nối không hợp lệ' }) connectionStatus?: SiteConnectionStatus;
  @IsOptional() @IsIn(SIMULATION_PROFILES as unknown as string[], { message: 'Kịch bản mô phỏng không hợp lệ' }) simulationProfile?: SimulationProfile;
  @IsOptional() @IsArray() @ArrayMaxSize(200, { message: 'Tối đa 200 thiết bị mỗi lần tạo' }) @ValidateNested({ each: true }) @Type(() => CreateDeviceDto)
  devices?: CreateDeviceDto[];
}

export class UpdateSiteDto extends SiteOptional {
  @notNull() @IsDecimalId('Mã khách hàng không hợp lệ') customerId?: string;
  @notNull() @trim() @IsString() @MinLength(1, { message: 'Tên công trình không được để trống' }) @MaxLength(200, { message: 'Tên công trình tối đa 200 ký tự' }) name?: string;
  @notNull() @trim() @IsString() @MaxLength(100) @Matches(SLUG_RE, { message: 'Slug chỉ gồm chữ thường, số và dấu gạch ngang' }) slug?: string;
  @notNull() @IsNumber({ maxDecimalPlaces: 2 }, { message: 'Công suất không hợp lệ' }) @Min(0, { message: 'Công suất không hợp lệ' }) @Max(9999999999, { message: 'Công suất quá lớn' }) capacityKwp?: number;
  @notNull() @IsIn(SITE_LIFECYCLE_STAGES as unknown as string[], { message: stageMsg }) lifecycleStage?: SiteLifecycleStage;
  @notNull() @IsIn(SITE_STATUSES as unknown as string[], { message: statusMsg }) status?: SiteStatus;
  @notNull() @IsIn(SITE_CONNECTION_STATUSES as unknown as string[], { message: 'Trạng thái kết nối không hợp lệ' }) connectionStatus?: SiteConnectionStatus;
}

export class ListSitesQuery extends PageQuery {
  @IsOptional() @IsIn(SITE_STATUSES as unknown as string[], { message: statusMsg }) status?: SiteStatus;
  @IsOptional() @IsIn(SITE_LIFECYCLE_STAGES as unknown as string[], { message: stageMsg }) lifecycleStage?: SiteLifecycleStage;
  @IsOptional() @IsIn(CONNECTOR_VENDORS as unknown as string[], { message: vendorMsg }) connectorVendor?: ConnectorVendor;
  @IsOptional() @IsDecimalId('Mã khách hàng không hợp lệ') customerId?: string;
  @IsOptional() @trim() @IsString() @MaxLength(100) province?: string;
}
