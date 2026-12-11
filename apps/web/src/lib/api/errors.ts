import { HttpError } from './client';

/** Trace id carried by a failed API call (body traceId, else X-Request-Id), if any. */
export function traceIdOf(err: unknown): string | undefined {
  return err instanceof HttpError && err.traceId ? err.traceId : undefined;
}

/** Message of an error, or the fallback. */
export function errorMessage(err: unknown, fallback: string): string {
  return err instanceof Error && err.message ? err.message : fallback;
}

interface ToastLike { (t: { title: string; description?: string; tone: 'error'; traceId?: string }): void }

/** Error toast carrying the trace id, so a user can quote it and an operator can find the server logs. */
export function toastError(toast: ToastLike, err: unknown, title: string, fallbackDescription?: string): void {
  const description = err instanceof Error && err.message ? err.message : fallbackDescription;
  toast({ title, description, tone: 'error', traceId: traceIdOf(err) });
}

/** Props for `ErrorState` from a query/mutation error: `<ErrorState message="…" {...errorStateProps(error)} />`. */
export function errorStateProps(err: unknown): { traceId?: string } {
  const traceId = traceIdOf(err);
  return traceId ? { traceId } : {};
}

/** Appends "Mã theo dõi: <id>" to an inline (plain-text) error message when the error has one. */
export function withTraceId(message: string, err: unknown): string {
  const id = traceIdOf(err);
  return id ? `${message} Mã theo dõi: ${id}` : message;
}
