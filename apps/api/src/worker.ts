import './instrumentation'; // must stay first (see main.ts)
import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { loadEnv, readEnv } from './config/env';
import { AppLogger } from './core/logging';
import { combineHooks, observabilityLogHook } from './observability/log-sink';
import { logBuffer } from './modules/logs/log-buffer';
import { WorkerModule } from './worker.module';

async function bootstrap() {
  loadEnv();
  const env = readEnv();
  const app = await NestFactory.createApplicationContext(WorkerModule, { bufferLogs: true });
  app.useLogger(new AppLogger({ format: env.logFormat, level: env.logLevel, onRecord: combineHooks(env.logPersist ? logBuffer.hook('worker') : undefined, observabilityLogHook()) }));
  app.enableShutdownHooks();
  new Logger('Worker').log('worker started');
}
void bootstrap();
