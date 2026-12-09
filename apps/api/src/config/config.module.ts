import { Global, Module } from '@nestjs/common';
import { loadEnv, readEnv, type AppEnv } from './env';

export const APP_ENV = Symbol('APP_ENV');

/**
 * Typed, validated configuration. Features inject `AppConfig` (a class token, so no @Inject needed) and never read
 * `process.env` themselves. `APP_ENV` stays for existing code.
 */
// Class + interface merge on purpose: a real class is the DI token (emitDecoratorMetadata), the interface gives the typed fields.
/* eslint-disable @typescript-eslint/no-unsafe-declaration-merging, @typescript-eslint/no-empty-object-type */
export abstract class AppConfig {}
export interface AppConfig extends AppEnv {}
/* eslint-enable @typescript-eslint/no-unsafe-declaration-merging, @typescript-eslint/no-empty-object-type */

@Global()
@Module({
  providers: [
    { provide: APP_ENV, useFactory: (): AppEnv => { loadEnv(); return readEnv(); } },
    { provide: AppConfig, useExisting: APP_ENV },
  ],
  exports: [APP_ENV, AppConfig],
})
export class ConfigModule {}
