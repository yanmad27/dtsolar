import { IsDateString, IsIn, IsOptional, IsString, MaxLength } from 'class-validator';
import { SITE_LIFECYCLE_STAGES, SITE_STAGE_NOTE_MAX, type SiteLifecycleStage, type SiteStageTransitionInput } from '@dt/shared';
import { blankToNull } from '../../core/validators';

export class StageTransitionDto implements SiteStageTransitionInput {
  @IsIn(SITE_LIFECYCLE_STAGES as unknown as string[], { message: 'Giai đoạn vòng đời không hợp lệ' }) toStage: SiteLifecycleStage;
  @IsOptional() @IsDateString({ strict: true }, { message: 'Thời điểm không hợp lệ' }) enteredAt?: string;
  @IsOptional() @blankToNull() @IsString() @MaxLength(SITE_STAGE_NOTE_MAX, { message: `Ghi chú tối đa ${SITE_STAGE_NOTE_MAX} ký tự` }) note?: string | null;
}
