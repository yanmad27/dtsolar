import { IsEmail, IsIn, IsOptional, IsString, Matches, MaxLength, MinLength } from 'class-validator';
import { CUSTOMER_STATUSES, CUSTOMER_TYPES, type CustomerStatus, type CustomerType } from '@dt/shared';
import { blankToNull, notNull, trim } from '../../core/validators';
import { PageQuery } from '../../core/pagination';

const typeMsg = 'Loại khách hàng không hợp lệ';
const statusMsg = 'Trạng thái không hợp lệ';

class CustomerFields {
  @notNull() @IsString({ message: 'Mã khách hàng không hợp lệ' }) @trim()
  @Matches(/^[A-Za-z0-9._-]{1,30}$/, { message: 'Mã khách hàng chỉ gồm chữ, số, . _ - (tối đa 30 ký tự)' })
  code?: string;

  @notNull() @IsIn(CUSTOMER_TYPES as unknown as string[], { message: typeMsg }) type?: CustomerType;
  @notNull() @IsIn(CUSTOMER_STATUSES as unknown as string[], { message: statusMsg }) status?: CustomerStatus;

  @IsOptional() @blankToNull() @IsString() @MaxLength(20, { message: 'Mã số thuế tối đa 20 ký tự' }) taxCode?: string | null;
  @IsOptional() @blankToNull() @IsString() @MaxLength(120, { message: 'Tên người liên hệ tối đa 120 ký tự' }) contactName?: string | null;
  @IsOptional() @blankToNull() @IsString() @MaxLength(30, { message: 'Xưng hô tối đa 30 ký tự' }) contactSalutation?: string | null;
  @IsOptional() @blankToNull() @IsString() @MaxLength(120, { message: 'Chức danh tối đa 120 ký tự' }) contactTitle?: string | null;
  @IsOptional() @blankToNull()
  @Matches(/^[0-9 +().-]{6,30}$/, { message: 'Số điện thoại không hợp lệ' })
  phone?: string | null;
  @IsOptional() @blankToNull() @IsEmail({}, { message: 'Email không hợp lệ' }) @MaxLength(200, { message: 'Email tối đa 200 ký tự' }) email?: string | null;
  @IsOptional() @blankToNull() @IsString() @MaxLength(300, { message: 'Địa chỉ tối đa 300 ký tự' }) address?: string | null;
  @IsOptional() @blankToNull() @IsString() @MaxLength(100, { message: 'Khu vực tối đa 100 ký tự' }) province?: string | null;
  @IsOptional() @blankToNull() @IsString() @MaxLength(2000, { message: 'Ghi chú tối đa 2000 ký tự' }) notes?: string | null;
}

export class CreateCustomerDto extends CustomerFields {
  @trim() @IsString({ message: 'Tên khách hàng là bắt buộc' })
  @MinLength(1, { message: 'Tên khách hàng là bắt buộc' }) @MaxLength(200, { message: 'Tên khách hàng tối đa 200 ký tự' })
  name: string;
}

export class UpdateCustomerDto extends CustomerFields {
  @notNull() @trim() @IsString() @MinLength(1, { message: 'Tên khách hàng không được để trống' }) @MaxLength(200, { message: 'Tên khách hàng tối đa 200 ký tự' })
  name?: string;
}

const RANGE_RE = /^\d{4}-\d{2}-\d{2}(T[\d:.]+(Z|[+-]\d{2}:?\d{2}))?$/;

export class ListCustomersQuery extends PageQuery {
  @IsOptional() @IsIn(CUSTOMER_STATUSES as unknown as string[], { message: statusMsg }) status?: CustomerStatus;
  @IsOptional() @IsIn(CUSTOMER_TYPES as unknown as string[], { message: typeMsg }) type?: CustomerType;
  @IsOptional() @trim() @IsString() @MaxLength(100) province?: string;
  /** `deleted=true` lists the org's soft-deleted customers instead (needs `customers:write`; `status`/`type`/`q`/sort still apply). */
  @IsOptional() @IsIn(['true', 'false'], { message: 'Giá trị deleted không hợp lệ' }) deleted?: 'true' | 'false';
  /** KPI window, `YYYY-MM-DD` (VN midnight) or an ISO instant (what the web sends): `from` inclusive, `to` exclusive. Both or neither; default = the 7 VN days ending today. */
  @IsOptional() @Matches(RANGE_RE, { message: 'Ngày bắt đầu không hợp lệ' }) from?: string;
  @IsOptional() @Matches(RANGE_RE, { message: 'Ngày kết thúc không hợp lệ' }) to?: string;
}
