import { Transform, Type } from 'class-transformer';
import { IsEmail, IsIn, IsInt, IsOptional, IsString, Matches, Max, MaxLength, Min, MinLength, ValidateIf } from 'class-validator';
import { CUSTOMER_STATUSES, CUSTOMER_TYPES, type CustomerStatus, type CustomerType } from '@dt/shared';

/** Trim strings; blank → null so optional fields can be cleared. */
const blankToNull = () => Transform(({ value }) => (typeof value === 'string' ? value.trim() || null : value));
/** Optional but never null: for NOT NULL columns (explicit null → 400). */
const notNull = () => ValidateIf((_o, v) => v !== undefined);
const trim = () => Transform(({ value }) => (typeof value === 'string' ? value.trim() : value));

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

export class ListCustomersQuery {
  @IsOptional() @trim() @IsString() @MaxLength(100) q?: string;
  @IsOptional() @IsIn(CUSTOMER_STATUSES as unknown as string[], { message: statusMsg }) status?: CustomerStatus;
  @IsOptional() @IsIn(CUSTOMER_TYPES as unknown as string[], { message: typeMsg }) type?: CustomerType;
  @IsOptional() @trim() @IsString() @MaxLength(100) province?: string;
  @IsOptional() @Type(() => Number) @IsInt({ message: 'Trang không hợp lệ' }) @Min(1, { message: 'Trang không hợp lệ' }) @Max(100000, { message: 'Trang không hợp lệ' }) page?: number;
  @IsOptional() @Type(() => Number) @IsInt({ message: 'Kích thước trang không hợp lệ' }) @Min(1) @Max(100, { message: 'Tối đa 100 dòng mỗi trang' }) pageSize?: number;
}
