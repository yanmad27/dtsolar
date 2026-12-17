import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsIn, IsISO8601, IsNumber, IsObject, IsOptional, IsString, Matches, Max, MaxLength, Min, ValidateNested } from 'class-validator';
import { IsDecimalId } from '../../core/validators';
import { CONNECTOR_VENDORS, DEVICE_STATUSES, type ConnectorVendor, type DeviceStatus, type IntegrationMode } from '@dt/shared';

export class CreateIntegrationDto {
  @IsDecimalId('Mã công trình không hợp lệ') siteId: string;
  @IsIn(CONNECTOR_VENDORS) vendor: ConnectorVendor;
  @IsIn(['native', 'bridge']) mode: IntegrationMode;
  @IsString() @MaxLength(120) @Matches(/^[\w.-]+$/) externalPlantId: string;
  @IsObject() config: Record<string, string>;
  @IsObject() credentials: Record<string, string>;
}
export class IntegrationEnabledDto { @IsBoolean() enabled: boolean }
export class IntegrationCredentialsDto { @IsObject() credentials: Record<string, string> }
export class IntegrationConfigDto {
  @IsObject() config: Record<string, string>;
  @IsString() @MaxLength(120) @Matches(/^[\w.-]+$/) externalPlantId: string;
}
export class ReadingDto {
  @IsString() @MaxLength(100) @Matches(/^[\w.:-]+$/) serial: string;
  @IsOptional() @IsString() @MaxLength(100) model?: string;
  @IsISO8601({ strict: true }) @Matches(/(?:Z|[+-]\d{2}:\d{2})$/) recordedAt: string;
  @IsIn(DEVICE_STATUSES) status: DeviceStatus;
  @IsOptional() @IsNumber() @Min(0) @Max(1e8) powerKw?: number | null;
  @IsOptional() @IsNumber() @Min(0) @Max(1e12) energyTodayKwh?: number | null;
  @IsOptional() @IsNumber() @Min(0) @Max(1e12) energyTotalKwh?: number | null;
  @IsOptional() @IsNumber() @Min(0) @Max(1e6) voltageV?: number | null;
  @IsOptional() @IsNumber() @Min(0) @Max(1e6) currentA?: number | null;
  @IsOptional() @IsNumber() @Min(-100) @Max(300) temperatureC?: number | null;
  @IsOptional() @IsNumber() @Min(0) @Max(100) batterySocPercent?: number | null;
  @IsOptional() @IsNumber() @Min(-1e8) @Max(1e8) batteryPowerKw?: number | null;
  @IsOptional() @IsNumber() @Min(-1e8) @Max(1e8) gridPowerKw?: number | null;
  @IsOptional() @IsNumber() @Min(0) @Max(1e8) loadPowerKw?: number | null;
}
export class ImportReadingsDto {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(500) @ValidateNested({ each: true }) @Type(() => ReadingDto) readings: ReadingDto[];
}
