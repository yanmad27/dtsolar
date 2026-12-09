import { Clock } from '../core/clock';
import { Module } from '@nestjs/common';
import { UsersController } from './users.controller';
import { UsersService } from './users.service';

@Module({ controllers: [UsersController], providers: [UsersService, Clock], exports: [UsersService] })
export class UsersModule {}
