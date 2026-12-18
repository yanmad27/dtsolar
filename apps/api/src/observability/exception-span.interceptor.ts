import { CallHandler, ExecutionContext, HttpException, Injectable, Module, NestInterceptor } from '@nestjs/common';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { SpanStatusCode, trace } from '@opentelemetry/api';
import { WsException } from '@nestjs/websockets';
import { redactValue } from '@dt/shared';
import { catchError, throwError, type Observable } from 'rxjs';

const STACK_MAX = 8000;

/** Records the exception on the active span with message/stack redacted (never raw `err.message`). ERROR status only for 5xx/unexpected. */
export function recordExceptionOnSpan(err: unknown): void {
  try {
    const span = trace.getActiveSpan();
    if (!span) return;
    const e = err instanceof Error ? err : new Error(String(err));
    // WsException is a client error like a 4xx; anything else non-HTTP/non-Ws is unexpected.
    const status = err instanceof HttpException ? err.getStatus() : err instanceof WsException ? 400 : 500;
    const message = redactValue(e.message) as string;
    const stack = e.stack ? (redactValue(e.stack, { maxString: STACK_MAX }) as string) : undefined;
    span.recordException({ name: e.name, message, stack });
    if (status >= 500) span.setStatus({ code: SpanStatusCode.ERROR, message });
  } catch { /* telemetry must never alter the response */ }
}

/** Sees every error thrown by a handler before the (core) exception filter turns it into a response, then rethrows it unchanged. */
@Injectable()
export class ExceptionSpanInterceptor implements NestInterceptor {
  intercept(_ctx: ExecutionContext, next: CallHandler): Observable<unknown> {
    return next.handle().pipe(catchError((err) => { recordExceptionOnSpan(err); return throwError(() => err); }));
  }
}

@Module({ providers: [{ provide: APP_INTERCEPTOR, useClass: ExceptionSpanInterceptor }] })
export class ObservabilityModule {}
