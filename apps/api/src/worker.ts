import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { loadEnv, readEnv } from './config/env';
import { AppLogger } from './core/logging';
import { logBuffer } from './modules/logs/log-buffer';
import { WorkerModule } from './worker.module';

async function bootstrap() {
  loadEnv();
  const env = readEnv();
  const app = await NestFactory.createApplicationContext(WorkerModule, { bufferLogs: true });
  app.useLogger(new AppLogger({ format: env.logFormat, level: env.logLevel, onRecord: env.logPersist ? logBuffer.hook('worker') : undefined }));
  app.enableShutdownHooks();
  new Logger('Worker').log('worker started');
}
void bootstrap();
