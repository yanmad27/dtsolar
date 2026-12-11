/** Error envelope returned by every failing endpoint (docs/api-contract.md). `traceId` = the request id (also the `X-Request-Id` response header). */
export interface ErrorBody { statusCode: number; error: string; message: string; details?: unknown; traceId?: string }
