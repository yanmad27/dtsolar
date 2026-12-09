import { Transform } from 'class-transformer';
import { IsEmail, IsNotEmpty, IsString, Matches, MaxLength, MinLength, registerDecorator, type ValidationOptions } from 'class-validator';

/** bcrypt ignores everything past 72 BYTES, so cap UTF-8 byte length (not chars). */
function MaxBytes(max: number, options?: ValidationOptions) {
  return (target: object, propertyName: string) => registerDecorator({
    name: 'maxBytes', target: target.constructor, propertyName, options,
    validator: { validate: (v: unknown) => typeof v === 'string' && Buffer.byteLength(v, 'utf8') <= max },
  });
}
const trim = (v: unknown) => (typeof v === 'string' ? v.trim() : v);

export class LoginDto {
  @IsString() @IsNotEmpty({ message: 'Thiếu mã tổ chức' }) @MaxLength(50) organizationCode: string;
  @IsEmail({}, { message: 'Email không hợp lệ' }) email: string;
  @IsString() @IsNotEmpty({ message: 'Thiếu mật khẩu' }) @MaxLength(200) password: string;
}

export class SignupDto {
  @Transform(({ value }) => trim(value)) @IsString({ message: 'Thiếu tên doanh nghiệp' }) @IsNotEmpty({ message: 'Thiếu tên doanh nghiệp' }) @MaxLength(255)
  organizationName: string;
  @Transform(({ value }) => { const t = trim(value); return typeof t === 'string' ? t.toUpperCase() : t; })
  @Matches(/^[A-Z0-9_-]{2,32}$/, { message: 'Mã doanh nghiệp gồm 2–32 ký tự A–Z, 0–9, "_" hoặc "-"' })
  organizationCode: string;
  @Transform(({ value }) => trim(value)) @IsString({ message: 'Thiếu họ tên' }) @IsNotEmpty({ message: 'Thiếu họ tên' }) @MaxLength(255)
  fullName: string;
  @Transform(({ value }) => { const t = trim(value); return typeof t === 'string' ? t.toLowerCase() : t; })
  @IsEmail({}, { message: 'Email không hợp lệ' }) @MaxLength(255)
  email: string;
  @IsString({ message: 'Thiếu mật khẩu' }) @MinLength(8, { message: 'Mật khẩu tối thiểu 8 ký tự' }) @MaxBytes(72, { message: 'Mật khẩu tối đa 72 byte (khoảng 72 ký tự không dấu)' })
  password: string;
}
