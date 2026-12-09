import { Module } from '@nestjs/common';
import { ThrottlerModule } from '@nestjs/throttler';
import { UsersModule } from '../users/users.module';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';

@Module({ imports: [UsersModule, ThrottlerModule.forRoot([{ ttl: 60_000, limit: 10 }])], controllers: [AuthController], providers: [AuthService] })
export class AuthModule {}
