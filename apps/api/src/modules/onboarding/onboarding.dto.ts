import { Type } from 'class-transformer';
import { IsBoolean, IsIn, IsInt, IsOptional, Max, Min, ValidateNested } from 'class-validator';
import { TOUR_STEPS, type OnboardingEvent, type TourStatus } from '@dt/shared';

export const TOUR_STATUSES: TourStatus[] = ['pending', 'in_progress', 'completed', 'skipped'];
export const ONBOARDING_EVENTS: OnboardingEvent[] = ['monitoring_viewed'];

class TourUpdateDto {
  @IsIn(TOUR_STATUSES, { message: 'Trạng thái hướng dẫn không hợp lệ' }) status: TourStatus;
  @IsOptional() @IsInt({ message: 'Bước không hợp lệ' }) @Min(0, { message: 'Bước không hợp lệ' }) @Max(TOUR_STEPS.length, { message: 'Bước không hợp lệ' }) step?: number;
}

export class UpdateOnboardingDto {
  @IsOptional() @ValidateNested() @Type(() => TourUpdateDto) tour?: TourUpdateDto;
  @IsOptional() @IsBoolean({ message: 'checklistDismissed phải là true/false' }) checklistDismissed?: boolean;
  @IsOptional() @IsBoolean({ message: 'reset phải là true/false' }) reset?: boolean;
}

export class OnboardingEventDto {
  @IsIn(ONBOARDING_EVENTS, { message: 'Sự kiện không hợp lệ' }) event: OnboardingEvent;
}
