import { ValidationPipe, type INestApplication } from '@nestjs/common';
import cookieParser from 'cookie-parser';
import { readEnv } from './config/env';

/** Shared by main.ts and e2e tests so both run the same pipeline. */
export function setupApp(app: INestApplication): void {
  const env = readEnv();
  app.setGlobalPrefix('api/v1');
  app.use(cookieParser());
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
  app.enableCors({ origin: env.corsOrigin, credentials: true });
}
