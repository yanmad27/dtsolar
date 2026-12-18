import { BadRequestException, ValidationPipe, type INestApplication } from '@nestjs/common';
import { json, type NextFunction, type Request, type Response } from 'express';
import cookieParser from 'cookie-parser';
import { BROWSER_TELEMETRY_LIMITS, BROWSER_TELEMETRY_PATH, SUPPORT_REPORT_BODY_LIMIT } from '@dt/shared';
import { AllExceptionsFilter, BAD_BODY_MESSAGE } from './common/http-exception.filter';
import { readEnv } from './config/env';
import { AppLogger, requestContextMiddleware } from './core/logging';
import { logBuffer } from './modules/logs/log-buffer';
import { combineHooks, observabilityLogHook } from './observability/log-sink';
import { AppIoAdapter } from './realtime/socket-io.adapter';

/** Shared by main.ts and e2e tests so both run the same pipeline. */
export function setupApp(app: INestApplication): void {
  const env = readEnv();
  // req.ip honours X-Forwarded-For only through the trusted proxy (default: off).
  app.getHttpAdapter().getInstance().set('trust proxy', env.trustProxy);
  const logger = new AppLogger({ format: env.logFormat, level: env.logLevel, onRecord: combineHooks(env.logPersist ? logBuffer.hook('api') : undefined, observabilityLogHook()) });
  app.useLogger(logger);
  app.use(requestContextMiddleware(logger));
  // Larger JSON limit for POST /support/reports only. Registered before Nest's default parser (added on init), which then skips an already-parsed body (`req._body`).
  // The wrapper is deliberate: Nest skips its default parsers when it finds a layer named 'jsonParser', which would leave every other route unparsed.
  // A malformed-JSON SyntaxError becomes a fixed-message 400 here: Nest would otherwise map it to BadRequestException(err.message) with raw parser text.
  const parse = (parser: ReturnType<typeof json>) => (req: Request, res: Response, next: NextFunction) =>
    parser(req, res, (err?: unknown) => {
      if (err instanceof SyntaxError && (err as { status?: number }).status === 400) return next(new BadRequestException(BAD_BODY_MESSAGE));
      next(err);
    });
  const reportsJson = parse(json({ limit: SUPPORT_REPORT_BODY_LIMIT }));
  const browserJson = parse(json({ limit: BROWSER_TELEMETRY_LIMITS.maxBodyBytes }));
  app.use((req: Request, res: Response, next: NextFunction) => {
    // Exactly POST /api/v1/support/reports (query string allowed); sub-paths and other methods keep the default limit.
    if (req.method === 'POST' && req.path.replace(/\/+$/, '').toLowerCase() === '/api/v1/support/reports') return reportsJson(req, res, next);
    // Exactly POST /api/v1/telemetry/browser: a small cap (32 KB) so the public-signup write path stays cheap.
    if (req.method === 'POST' && req.path.replace(/\/+$/, '').toLowerCase() === `/api/v1${BROWSER_TELEMETRY_PATH}`) return browserJson(req, res, next);
    next();
  });
  // In addition to the APP_FILTER in CommonModule: errors raised by middleware/body parsers reach Nest's app-level error layer, which only applies filters registered here.
  app.useGlobalFilters(new AllExceptionsFilter());
  // Same options as Nest's default JSON parser (registered later, then skips the already-parsed body); exists only for the error mapping above.
  app.use(parse(json()));
  app.setGlobalPrefix('api/v1');
  app.use(cookieParser());
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
  app.useWebSocketAdapter(new AppIoAdapter(app, env.corsOrigin, { cfg: env.redis, prefix: env.queuePrefix }));
  app.enableCors({ origin: env.corsOrigin, credentials: true });
}
