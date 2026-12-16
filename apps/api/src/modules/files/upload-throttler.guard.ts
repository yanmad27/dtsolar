import { Injectable } from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';
import { readEnv } from '../../config/env';
import type { AuthUser } from '../../common/decorators';

/** Limit / window for `POST /files`, read per request from the validated env (FILE_UPLOAD_RATE_LIMIT, FILE_UPLOAD_RATE_WINDOW_SECONDS). */
export const UPLOAD_RATE_LIMIT = () => readEnv().fileUploadRateLimit;
export const UPLOAD_RATE_TTL_MS = () => readEnv().fileUploadRateWindowSeconds * 1000;

/**
 * Upload rate limit keyed by ORGANIZATION (from the verified JWT, never a header), not by IP and not by user: the quota is
 * per organization too, so one tenant cannot multiply its allowance with more users, and users behind one office NAT do
 * not share a bucket with other tenants. Counters live in the shared Redis (RedisThrottlerStorage, #13) and fail OPEN
 * when Redis is unreachable. Runs as a controller guard, i.e. after the global JWT guard and BEFORE multer stages the body.
 */
@Injectable()
export class UploadThrottlerGuard extends ThrottlerGuard {
  protected override async getTracker(req: Record<string, unknown>): Promise<string> {
    const user = req.user as AuthUser | undefined;
    return user?.organizationId ? `org:${user.organizationId}` : `ip:${String(req.ip)}`;
  }

  protected override async getErrorMessage(): Promise<string> {
    return 'Tải tệp quá nhanh, vui lòng thử lại sau ít phút';
  }
}
