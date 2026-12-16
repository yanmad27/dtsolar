import { BadRequestException, ConflictException, ForbiddenException, HttpException, NotFoundException, UnauthorizedException } from '@nestjs/common';

/** Central catalogue of standard errors (Vietnamese). Body stays {statusCode, error, message, details?}. */
export const ERRORS = {
  UNAUTHENTICATED: { status: 401, message: 'Chưa đăng nhập' },
  SESSION_INVALID: { status: 401, message: 'Phiên đăng nhập không hợp lệ hoặc đã hết hạn' },
  FORBIDDEN: { status: 403, message: 'Bạn không có quyền thực hiện thao tác này' },
  NOT_FOUND: { status: 404, message: 'Không tìm thấy dữ liệu' },
  CONFLICT: { status: 409, message: 'Dữ liệu đã tồn tại' },
  VALIDATION: { status: 400, message: 'Dữ liệu không hợp lệ' },
  INTERNAL: { status: 500, message: 'Lỗi hệ thống' },
} as const;
export type ErrorKey = keyof typeof ERRORS;

/** Build the standard exception for a catalogue key; `message` overrides the default text (e.g. "Không tìm thấy khách hàng"). */
export function appError(key: ErrorKey, message?: string): HttpException {
  const msg = message ?? ERRORS[key].message;
  switch (key) {
    case 'UNAUTHENTICATED': case 'SESSION_INVALID': return new UnauthorizedException(msg);
    case 'FORBIDDEN': return new ForbiddenException(msg);
    case 'NOT_FOUND': return new NotFoundException(msg);
    case 'CONFLICT': return new ConflictException(msg);
    case 'VALIDATION': return new BadRequestException(msg);
    default: return new HttpException(msg, ERRORS[key].status);
  }
}

/** PostgreSQL unique violation (SQLSTATE 23505). TypeORM wraps the pg error in `QueryFailedError.driverError`; a raw pg error carries `code` itself. */
export const isDupKey = (e: unknown): boolean => {
  const x = e as { code?: string; driverError?: { code?: string } } | null | undefined;
  return (x?.driverError?.code ?? x?.code) === '23505';
};

/** Name of the violated unique constraint/index for a PG unique violation (`driverError.constraint`), else undefined. Use it to pick a per-constraint 409 message. */
export const dupKeyConstraint = (e: unknown): string | undefined => {
  if (!isDupKey(e)) return undefined;
  const x = e as { constraint?: string; driverError?: { constraint?: string } };
  return x.driverError?.constraint ?? x.constraint;
};
