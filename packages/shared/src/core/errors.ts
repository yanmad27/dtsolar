/** Error envelope returned by every failing endpoint (docs/api-contract.md). */
export interface ErrorBody { statusCode: number; error: string; message: string; details?: unknown }
