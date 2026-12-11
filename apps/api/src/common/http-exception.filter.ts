import { ArgumentsHost, Catch, ExceptionFilter, HttpException, HttpStatus, Logger } from '@nestjs/common';
import type { Response } from 'express';
import type { ErrorBody } from '@dt/shared';
import { ERRORS } from '../core/errors';
import { currentContext } from '../core/request-context';

const NAMES: Record<number, string> = {
  400: 'Bad Request', 401: 'Unauthorized', 403: 'Forbidden', 404: 'Not Found', 409: 'Conflict', 413: 'Payload Too Large', 415: 'Unsupported Media Type', 422: 'Unprocessable Entity', 431: 'Request Header Fields Too Large', 500: 'Internal Server Error',
};

const PARSER_TYPES = new Set(['entity.too.large', 'entity.parse.failed', 'encoding.unsupported', 'charset.unsupported', 'request.aborted', 'request.size.invalid', 'stream.encoding.set']);
export const BAD_BODY_MESSAGE = 'Dữ liệu gửi lên không hợp lệ';
const PARSER_MESSAGES: Record<number, string> = { 413: 'Dữ liệu gửi lên quá lớn' };

/** Client errors raised by Express body-parser/raw-body: numeric 4xx plus `expose === true` or a known `type`. Anything else is not trusted. */
function parserClientStatus(ex: unknown): number | undefined {
  if (!ex || typeof ex !== 'object' || ex instanceof HttpException) return undefined;
  const e = ex as { status?: unknown; statusCode?: unknown; expose?: unknown; type?: unknown };
  const code = typeof e.status === 'number' ? e.status : e.statusCode;
  if (typeof code !== 'number' || !Number.isInteger(code) || code < 400 || code > 499) return undefined;
  if (e.expose === true || (typeof e.type === 'string' && PARSER_TYPES.has(e.type))) return code;
  return undefined;
}

/** Every error → {statusCode, error, message, details?, traceId?}. `traceId` is the request id of the ambient context. */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly log = new Logger('Errors');
  catch(ex: unknown, host: ArgumentsHost): void {
    // Global filters also see non-HTTP contexts (e.g. sockets); those have their own handling and no express response to write.
    if (host.getType() !== 'http') throw ex;
    const res = host.switchToHttp().getResponse<Response>();
    let body: ErrorBody;
    if (ex instanceof HttpException) {
      const statusCode = ex.getStatus();
      const r = ex.getResponse();
      const raw = typeof r === 'string' ? r : (r as { message?: string | string[] }).message ?? ex.message;
      body = {
        statusCode, error: NAMES[statusCode] ?? 'Error',
        message: Array.isArray(raw) ? ERRORS.VALIDATION.message : raw,
        ...(Array.isArray(raw) ? { details: raw } : {}),
      };
    } else if (parserClientStatus(ex) !== undefined) {
      const statusCode = parserClientStatus(ex) as number;
      // Fixed Vietnamese text only: never the parser message (it can name sizes/charsets) or the body.
      this.log.warn(`Body parser rejected the request (${(ex as { type?: string }).type ?? statusCode})`, { status: statusCode });
      body = { statusCode, error: NAMES[statusCode] ?? 'Error', message: PARSER_MESSAGES[statusCode] ?? BAD_BODY_MESSAGE };
    } else {
      this.log.error(ex instanceof Error ? ex.message : String(ex), ex instanceof Error ? ex.stack : undefined, { status: 500 });
      body = { statusCode: HttpStatus.INTERNAL_SERVER_ERROR, error: 'Internal Server Error', message: ERRORS.INTERNAL.message };
    }
    if (ex instanceof HttpException && body.statusCode >= 500) this.log.error(body.message, ex.stack, { status: body.statusCode });
    const traceId = currentContext()?.requestId;
    if (traceId) body.traceId = traceId;
    if (res.headersSent) {
      this.log.warn(`Response already sent; error ${body.statusCode} not written`, { status: body.statusCode });
      return;
    }
    res.status(body.statusCode).json(body);
  }
}
