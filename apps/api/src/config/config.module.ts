import { Global, Module } from '@nestjs/common';
import { loadEnv, readEnv, type AppEnv } from './env';

export const APP_ENV = Symbol('APP_ENV');

@Global()
@Module({
  providers: [{ provide: APP_ENV, useFactory: (): AppEnv => { loadEnv(); return readEnv(); } }],
  exports: [APP_ENV],
})
export class ConfigModule {}
