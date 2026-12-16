import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, ArrayUnique, IsArray, IsDateString, IsIn, IsOptional, IsString, Matches, MaxLength, ValidateNested } from 'class-validator';
import { BULK_STAGE_MAX_SITES, SITE_LIFECYCLE_STAGES, SITE_STAGE_NOTE_MAX, type BulkStageTransitionInput, type SiteLifecycleStage } from '@dt/shared';
import { blankToNull, DECIMAL_ID_RE } from '../../core/validators';
import { StageActivityDto } from '../sites/stage-history.dto';

export class BulkStageTransitionDto implements BulkStageTransitionInput {
  @IsArray({ message: 'Danh sách công trình không hợp lệ' })
  @ArrayMinSize(1, { message: 'Chọn ít nhất một công trình' })
  @ArrayMaxSize(BULK_STAGE_MAX_SITES, { message: `Tối đa ${BULK_STAGE_MAX_SITES} công trình mỗi lần` })
  @ArrayUnique({ message: 'Danh sách công trình bị trùng' })
  @IsString({ each: true, message: 'Mã công trình không hợp lệ' })
  @Matches(DECIMAL_ID_RE, { each: true, message: 'Mã công trình không hợp lệ' })
  siteIds: string[];
  @IsIn(SITE_LIFECYCLE_STAGES as unknown as string[], { message: 'Giai đoạn vòng đời không hợp lệ' }) toStage: SiteLifecycleStage;
  @IsOptional() @IsDateString({ strict: true }, { message: 'Thời điểm không hợp lệ' }) enteredAt?: string;
  @IsOptional() @blankToNull() @IsString() @MaxLength(SITE_STAGE_NOTE_MAX, { message: `Ghi chú tối đa ${SITE_STAGE_NOTE_MAX} ký tự` }) note?: string | null;
  @IsOptional() @ValidateNested() @Type(() => StageActivityDto) logActivity?: StageActivityDto;
}
