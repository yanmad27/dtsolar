import { Transform } from 'class-transformer';
import { IsEmail, IsNotEmpty, IsString, Matches, MaxLength, MinLength } from 'class-validator';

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
  @IsString({ message: 'Thiếu mật khẩu' }) @MinLength(8, { message: 'Mật khẩu tối thiểu 8 ký tự' }) @MaxLength(200)
  password: string;
}
