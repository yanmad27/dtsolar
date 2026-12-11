import { AsyncLocalStorage } from 'node:async_hooks';

/** Ambient context of the current HTTP request, socket message or worker job. Mutable on purpose (org is known after auth). */
export interface RequestContext {
  requestId?: string;
  organizationId?: string;
  userId?: string;
  /** Client-supplied label (X-Session-Id) for grouping a browsing session; never an auth credential. */
  sessionId?: string;
  jobId?: string;
  jobName?: string;
}

/** Shape accepted for client-supplied trace labels (X-Request-Id, X-Session-Id). */
export const SAFE_TRACE_ID = /^[\w.:-]{8,64}$/;

const als = new AsyncLocalStorage<RequestContext>();

export const runWithContext = <T>(ctx: RequestContext, fn: () => T): T => als.run(ctx, fn);
export const currentContext = (): RequestContext | undefined => als.getStore();
/** Merge fields into the active context (no-op outside one). Used by guards once the JWT is verified. */
export const setContext = (patch: Partial<RequestContext>): void => {
  const c = als.getStore();
  if (c) Object.assign(c, patch);
};
