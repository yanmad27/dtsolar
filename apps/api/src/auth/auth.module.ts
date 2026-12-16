import { Module } from '@nestjs/common';
import { ThrottlerModule } from '@nestjs/throttler';
import { ThrottleModule } from '../throttle/throttle.module';
import { RedisThrottlerStorage } from '../throttle/redis-throttler-storage';
import { UsersModule } from '../users/users.module';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';

@Module({ imports: [UsersModule, ThrottlerModule.forRootAsync({ imports: [ThrottleModule], inject: [RedisThrottlerStorage], useFactory: (storage: RedisThrottlerStorage) => ({ throttlers: [{ ttl: 60_000, limit: 10 }], storage }) })], controllers: [AuthController], providers: [AuthService] })
export class AuthModule {}
