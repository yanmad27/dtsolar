import { IsDateString, IsIn, IsOptional, IsString, MaxLength } from 'class-validator';
import { CUSTOMER_ACTIVITY_NOTE_MAX, CUSTOMER_ACTIVITY_TYPES, type CustomerActivityInput, type CustomerActivityType } from '@dt/shared';
import { blankToNull, IsDecimalId, notNull } from '../../core/validators';

const typeMsg = 'Loại hoạt động không hợp lệ';
const atMsg = 'Thời điểm không hợp lệ';
const noteMsg = `Ghi chú tối đa ${CUSTOMER_ACTIVITY_NOTE_MAX} ký tự`;

export class CreateActivityDto implements CustomerActivityInput {
  @IsIn(CUSTOMER_ACTIVITY_TYPES as unknown as string[], { message: typeMsg }) type: CustomerActivityType;
  @IsOptional() @IsDateString({ strict: true }, { message: atMsg }) occurredAt?: string;
  @IsOptional() @blankToNull() @IsDecimalId('Mã công trình không hợp lệ') siteId?: string | null;
  @IsOptional() @blankToNull() @IsString() @MaxLength(CUSTOMER_ACTIVITY_NOTE_MAX, { message: noteMsg }) note?: string | null;
}

export class UpdateActivityDto {
  @notNull() @IsIn(CUSTOMER_ACTIVITY_TYPES as unknown as string[], { message: typeMsg }) type?: CustomerActivityType;
  @notNull() @IsDateString({ strict: true }, { message: atMsg }) occurredAt?: string;
  @IsOptional() @blankToNull() @IsDecimalId('Mã công trình không hợp lệ') siteId?: string | null;
  @IsOptional() @blankToNull() @IsString() @MaxLength(CUSTOMER_ACTIVITY_NOTE_MAX, { message: noteMsg }) note?: string | null;
}
