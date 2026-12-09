import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsIn, IsOptional, IsString, Matches, MaxLength, ValidateIf, ValidateNested } from 'class-validator';
import { TICKET_NOTES_MAX, TICKET_PRIORITIES, TICKET_STATUSES, type Severity, type TicketStatus } from '@dt/shared';
import { PageQuery } from '../../core/pagination';
import { blankToNull, IsDecimalId, notNull, trim } from '../../core/validators';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const PRIORITY_MSG = 'Mức ưu tiên không hợp lệ';

export class ChecklistItemDto {
  @trim() @IsString({ message: 'Nội dung mục kiểm tra không hợp lệ' }) @MaxLength(200, { message: 'Mục kiểm tra tối đa 200 ký tự' }) text: string;
  @IsBoolean({ message: 'Trạng thái mục kiểm tra không hợp lệ' }) done: boolean;
}

export class CreateTicketDto {
  @IsOptional() @IsDecimalId('Mã công trình không hợp lệ') siteId?: string;
  @IsOptional() @IsDecimalId('Mã cảnh báo không hợp lệ') alertId?: string;
  @IsOptional() @IsDecimalId('Mã phân tích không hợp lệ') analysisId?: string;
  @IsOptional() @trim() @IsString({ message: 'Tiêu đề không hợp lệ' }) @MaxLength(200, { message: 'Tiêu đề tối đa 200 ký tự' }) title?: string;
  @IsOptional() @blankToNull() @ValidateIf((_o, v) => v !== null) @IsString({ message: 'Mô tả sự cố không hợp lệ' }) @MaxLength(5000, { message: 'Mô tả tối đa 5000 ký tự' }) issue?: string | null;
  @IsOptional() @IsIn(TICKET_PRIORITIES as unknown as string[], { message: PRIORITY_MSG }) priority?: Severity;
  @IsOptional() @ValidateIf((_o, v) => v !== null) @IsDecimalId('Mã kỹ thuật viên không hợp lệ') assigneeId?: string | null;
  @IsOptional() @blankToNull() @ValidateIf((_o, v) => v !== null) @Matches(DATE_RE, { message: 'Hạn xử lý phải có dạng yyyy-MM-dd' }) dueDate?: string | null;
  @IsOptional() @blankToNull() @ValidateIf((_o, v) => v !== null) @IsString({ message: 'Ghi chú không hợp lệ' }) @MaxLength(TICKET_NOTES_MAX, { message: `Ghi chú tối đa ${TICKET_NOTES_MAX} ký tự` }) notes?: string | null;
  @IsOptional() @IsArray({ message: 'Danh mục kiểm tra không hợp lệ' }) @ArrayMaxSize(50, { message: 'Tối đa 50 mục kiểm tra' }) @ValidateNested({ each: true }) @Type(() => ChecklistItemDto) checklist?: ChecklistItemDto[];
}

/** Fields only: `status` / organization are NOT part of this DTO (the global pipe strips them). */
export class UpdateTicketDto {
  @notNull() @trim() @IsString({ message: 'Tiêu đề không hợp lệ' }) @MaxLength(200, { message: 'Tiêu đề tối đa 200 ký tự' }) title?: string;
  @IsOptional() @blankToNull() @ValidateIf((_o, v) => v !== null) @IsString({ message: 'Mô tả sự cố không hợp lệ' }) @MaxLength(5000, { message: 'Mô tả tối đa 5000 ký tự' }) issue?: string | null;
  @notNull() @IsIn(TICKET_PRIORITIES as unknown as string[], { message: PRIORITY_MSG }) priority?: Severity;
  @IsOptional() @ValidateIf((_o, v) => v !== null) @IsDecimalId('Mã kỹ thuật viên không hợp lệ') assigneeId?: string | null;
  @IsOptional() @blankToNull() @ValidateIf((_o, v) => v !== null) @Matches(DATE_RE, { message: 'Hạn xử lý phải có dạng yyyy-MM-dd' }) dueDate?: string | null;
  @IsOptional() @blankToNull() @ValidateIf((_o, v) => v !== null) @IsString({ message: 'Ghi chú không hợp lệ' }) @MaxLength(TICKET_NOTES_MAX, { message: `Ghi chú tối đa ${TICKET_NOTES_MAX} ký tự` }) notes?: string | null;
  @notNull() @IsArray({ message: 'Danh mục kiểm tra không hợp lệ' }) @ArrayMaxSize(50, { message: 'Tối đa 50 mục kiểm tra' }) @ValidateNested({ each: true }) @Type(() => ChecklistItemDto) checklist?: ChecklistItemDto[];
}

export class ChangeStatusDto {
  @IsIn(TICKET_STATUSES as unknown as string[], { message: 'Trạng thái không hợp lệ' }) status: TicketStatus;
  @IsOptional() @trim() @IsString({ message: 'Ghi chú không hợp lệ' }) @MaxLength(500, { message: 'Ghi chú tối đa 500 ký tự' }) note?: string;
}

/** `yyyy-MM-dd` (VN midnight of that day) or an ISO instant. `from` inclusive, `to` exclusive. */
const RANGE_RE = /^\d{4}-\d{2}-\d{2}(T[\d:.]+(Z|[+-]\d{2}:?\d{2}))?$/;
export class ListTicketsQuery extends PageQuery {
  @IsOptional() @Matches(RANGE_RE, { message: 'Ngày bắt đầu không hợp lệ' }) from?: string;
  @IsOptional() @Matches(RANGE_RE, { message: 'Ngày kết thúc không hợp lệ' }) to?: string;
  @IsOptional() @IsIn(TICKET_STATUSES as unknown as string[], { message: 'Trạng thái không hợp lệ' }) status?: TicketStatus;
  @IsOptional() @IsIn(TICKET_PRIORITIES as unknown as string[], { message: PRIORITY_MSG }) priority?: Severity;
  @IsOptional() @IsDecimalId('Mã công trình không hợp lệ') siteId?: string;
  @IsOptional() @IsDecimalId('Mã kỹ thuật viên không hợp lệ') assigneeId?: string;
}
