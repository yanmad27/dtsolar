import { CanActivate, ExecutionContext, Inject, Injectable } from '@nestjs/common';
import { userOf } from '../../common/decorators';
import { APP_ENV } from '../../config/config.module';
import type { AppEnv } from '../../config/env';
import { BrowserTelemetryLimiter } from './browser-telemetry-limiter';

/** Charges one REQUEST per call after authentication and before body validation, so 400s, empty batches and 429s are not free. */
@Injectable()
export class BrowserTelemetryRequestGuard implements CanActivate {
  constructor(@Inject(APP_ENV) private readonly env: AppEnv, private readonly limiter: BrowserTelemetryLimiter) {}
  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    if (!this.env.browserTelemetry.enabled) return true;
    const u = userOf(ctx);
    await this.limiter.consumeRequest(u.organizationId, u.userId);
    return true;
  }
}
