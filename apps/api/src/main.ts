import './instrumentation'; // must stay first: patches http/pg/ioredis before Nest loads them (no-op unless OBSERVABILITY_ENABLED)
import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { setupApp } from './app.setup';
import { loadEnv, readEnv } from './config/env';

async function bootstrap() {
  loadEnv();
  const app = await NestFactory.create(AppModule, { bufferLogs: true });
  setupApp(app);
  app.enableShutdownHooks(); // flushes the log buffer (LogsWriterService.onModuleDestroy) on SIGTERM/SIGINT
  const { port } = readEnv();
  await app.listen(port);
  new Logger('Bootstrap').log(`API listening on http://localhost:${port}/api/v1`);
}
void bootstrap();
