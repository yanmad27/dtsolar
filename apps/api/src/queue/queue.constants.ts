export const MAINTENANCE_QUEUE = 'maintenance';
export const JOB_PURGE_REFRESH_TOKENS = 'maintenance.purge-refresh-tokens';
export interface PurgeRefreshTokensData { retentionDays?: number }
export interface PurgeRefreshTokensResult { deleted: number; families: number; cutoff: string }
