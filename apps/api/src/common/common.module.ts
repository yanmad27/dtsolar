import { Global, Module } from '@nestjs/common';
import { APP_FILTER, APP_GUARD, DiscoveryModule } from '@nestjs/core';
import { JwtModule } from '@nestjs/jwt';
import { APP_ENV } from '../config/config.module';
import type { AppEnv } from '../config/env';
import { AllExceptionsFilter } from './http-exception.filter';
import { GatewayGuardCheck } from './ws-security';
import { JwtAuthGuard, PermissionsGuard, TenantGuard } from './guards';

@Global()
@Module({
  imports: [
    DiscoveryModule,
    JwtModule.registerAsync({
      inject: [APP_ENV],
      useFactory: (env: AppEnv) => ({ secret: env.jwtSecret, signOptions: { algorithm: 'HS256', expiresIn: env.accessTtlSeconds } }),
    }),
  ],
  providers: [
    GatewayGuardCheck,
    { provide: APP_FILTER, useClass: AllExceptionsFilter },
    // Order matters: authenticate → resolve tenant → check permissions.
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    { provide: APP_GUARD, useClass: TenantGuard },
    { provide: APP_GUARD, useClass: PermissionsGuard },
  ],
  exports: [JwtModule],
})
export class CommonModule {}
