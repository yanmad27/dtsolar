import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { setupApp } from './app.setup';
import { loadEnv, readEnv } from './config/env';

async function bootstrap() {
  loadEnv();
  const app = await NestFactory.create(AppModule);
  setupApp(app);
  const { port } = readEnv();
  await app.listen(port);
  console.log(`API listening on http://localhost:${port}/api/v1`);
}
void bootstrap();
