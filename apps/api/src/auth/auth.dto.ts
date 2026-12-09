import { IsEmail, IsNotEmpty, IsString, MaxLength } from 'class-validator';

export class LoginDto {
  @IsString() @IsNotEmpty({ message: 'Thiếu mã tổ chức' }) @MaxLength(50) organizationCode: string;
  @IsEmail({}, { message: 'Email không hợp lệ' }) email: string;
  @IsString() @IsNotEmpty({ message: 'Thiếu mật khẩu' }) @MaxLength(200) password: string;
}
