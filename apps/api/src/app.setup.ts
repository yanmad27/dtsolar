import { ValidationPipe, type INestApplication } from '@nestjs/common';
import { json, type NextFunction, type Request, type Response } from 'express';
import cookieParser from 'cookie-parser';
import { SUPPORT_REPORT_BODY_LIMIT } from '@dt/shared';
import { readEnv } from './config/env';
import { AppLogger, requestContextMiddleware } from './core/logging';
import { logBuffer } from './modules/logs/log-buffer';
import { AppIoAdapter } from './realtime/socket-io.adapter';

/** Shared by main.ts and e2e tests so both run the same pipeline. */
export function setupApp(app: INestApplication): void {
  const env = readEnv();
  // req.ip honours X-Forwarded-For only through the trusted proxy (default: off).
  app.getHttpAdapter().getInstance().set('trust proxy', env.trustProxy);
  const logger = new AppLogger({ format: env.logFormat, level: env.logLevel, onRecord: env.logPersist ? logBuffer.hook('api') : undefined });
  app.useLogger(logger);
  app.use(requestContextMiddleware(logger));
  // Larger JSON limit for POST /support/reports only. Registered before Nest's default parser (added on init), which then skips an already-parsed body (`req._body`).
  // The wrapper is deliberate: Nest skips its default parsers when it finds a layer named 'jsonParser', which would leave every other route unparsed.
  const reportsJson = json({ limit: SUPPORT_REPORT_BODY_LIMIT });
  app.use((req: Request, res: Response, next: NextFunction) => {
    // Exactly POST /api/v1/support/reports (query string allowed); sub-paths and other methods keep the default limit.
    if (req.method === 'POST' && req.path.replace(/\/+$/, '') === '/api/v1/support/reports') return reportsJson(req, res, next);
    next();
  });
  app.setGlobalPrefix('api/v1');
  app.use(cookieParser());
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
  app.useWebSocketAdapter(new AppIoAdapter(app, env.corsOrigin));
  app.enableCors({ origin: env.corsOrigin, credentials: true });
}
