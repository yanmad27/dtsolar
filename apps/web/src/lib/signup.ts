import type { SignupRequest } from '@dt/shared';

/** Client-side normalisation + validation mirroring the API rules; returns Vietnamese error or the request body. */
export function prepareSignup(f: SignupRequest): { error: string } | { body: SignupRequest } {
  const body: SignupRequest = {
    organizationName: f.organizationName.trim(),
    organizationCode: f.organizationCode.trim().toUpperCase(),
    fullName: f.fullName.trim(),
    email: f.email.trim().toLowerCase(),
    password: f.password,
  };
  if (!body.organizationName) return { error: 'Vui lòng nhập tên doanh nghiệp.' };
  if (!/^[A-Z0-9_-]{2,32}$/.test(body.organizationCode)) return { error: 'Mã doanh nghiệp gồm 2–32 ký tự A–Z, 0–9, "_" hoặc "-".' };
  if (!body.fullName) return { error: 'Vui lòng nhập họ tên.' };
  if (!/^\S+@\S+\.\S+$/.test(body.email)) return { error: 'Email không hợp lệ.' };
  if (body.password.length < 8) return { error: 'Mật khẩu tối thiểu 8 ký tự.' };
  if (new TextEncoder().encode(body.password).length > 72) return { error: 'Mật khẩu tối đa 72 byte (khoảng 72 ký tự không dấu).' };
  return { body };
}
