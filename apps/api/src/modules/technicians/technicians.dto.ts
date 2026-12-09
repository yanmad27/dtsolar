import { IsEmail, IsString, MaxLength, MinLength } from 'class-validator';
import { trim } from '../../core/validators';

export class CreateTechnicianDto {
  @trim() @IsString({ message: 'Họ tên không hợp lệ' }) @MinLength(1, { message: 'Vui lòng nhập họ tên' }) @MaxLength(255, { message: 'Họ tên tối đa 255 ký tự' }) fullName: string;
  @trim() @IsEmail({}, { message: 'Email không hợp lệ' }) @MaxLength(255, { message: 'Email tối đa 255 ký tự' }) email: string;
}
