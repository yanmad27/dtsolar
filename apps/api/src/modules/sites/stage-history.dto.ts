import { Type } from 'class-transformer';
import { IsDateString, IsIn, IsOptional, IsString, MaxLength, ValidateNested } from 'class-validator';
import { CUSTOMER_ACTIVITY_NOTE_MAX, CUSTOMER_ACTIVITY_TYPES, SITE_LIFECYCLE_STAGES, SITE_STAGE_NOTE_MAX, type CustomerActivityType, type SiteLifecycleStage, type SiteStageTransitionWithActivityInput, type StageChangeActivityInput } from '@dt/shared';
import { blankToNull } from '../../core/validators';

export class StageActivityDto implements StageChangeActivityInput {
  @IsIn(CUSTOMER_ACTIVITY_TYPES as unknown as string[], { message: 'Loại hoạt động không hợp lệ' }) type: CustomerActivityType;
  @IsOptional() @blankToNull() @IsString() @MaxLength(CUSTOMER_ACTIVITY_NOTE_MAX, { message: `Ghi chú tối đa ${CUSTOMER_ACTIVITY_NOTE_MAX} ký tự` }) note?: string | null;
}

export class StageTransitionDto implements SiteStageTransitionWithActivityInput {
  @IsIn(SITE_LIFECYCLE_STAGES as unknown as string[], { message: 'Giai đoạn vòng đời không hợp lệ' }) toStage: SiteLifecycleStage;
  @IsOptional() @IsDateString({ strict: true }, { message: 'Thời điểm không hợp lệ' }) enteredAt?: string;
  @IsOptional() @blankToNull() @IsString() @MaxLength(SITE_STAGE_NOTE_MAX, { message: `Ghi chú tối đa ${SITE_STAGE_NOTE_MAX} ký tự` }) note?: string | null;
  @IsOptional() @ValidateNested() @Type(() => StageActivityDto) activity?: StageActivityDto;
}
