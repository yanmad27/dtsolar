import { IsIn, IsOptional, Matches } from 'class-validator';
import { SIMULATION_PROFILES, type SimulationProfile } from '@dt/shared';

export class SimulateTelemetryDto {
  @IsOptional() @IsIn(SIMULATION_PROFILES as unknown as string[], { message: 'Kịch bản mô phỏng không hợp lệ' }) profile?: SimulationProfile;
  @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'Ngày không hợp lệ (yyyy-MM-dd)' }) anchorDate?: string;
}
