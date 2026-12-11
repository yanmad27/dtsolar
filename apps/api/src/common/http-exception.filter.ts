import { ArgumentsHost, Catch, ExceptionFilter, HttpException, HttpStatus, Logger } from '@nestjs/common';
import type { Response } from 'express';
import type { ErrorBody } from '@dt/shared';
import { ERRORS } from '../core/errors';
import { currentContext } from '../core/request-context';

const NAMES: Record<number, string> = {
  400: 'Bad Request', 401: 'Unauthorized', 403: 'Forbidden', 404: 'Not Found', 409: 'Conflict', 413: 'Payload Too Large', 422: 'Unprocessable Entity', 500: 'Internal Server Error',
};

/** Every error → {statusCode, error, message, details?, traceId?}. `traceId` is the request id of the ambient context. */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly log = new Logger('Errors');
  catch(ex: unknown, host: ArgumentsHost): void {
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
    } else {
      this.log.error(ex instanceof Error ? ex.message : String(ex), ex instanceof Error ? ex.stack : undefined, { status: 500 });
      body = { statusCode: HttpStatus.INTERNAL_SERVER_ERROR, error: 'Internal Server Error', message: ERRORS.INTERNAL.message };
    }
    if (ex instanceof HttpException && body.statusCode >= 500) this.log.error(body.message, undefined, { status: body.statusCode });
    const traceId = currentContext()?.requestId;
    if (traceId) body.traceId = traceId;
    res.status(body.statusCode).json(body);
  }
}
