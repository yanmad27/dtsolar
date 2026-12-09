import { Clock } from '../../core/clock';
import { Module } from '@nestjs/common';
import { CustomersController } from './customers.controller';
import { CustomersService } from './customers.service';

@Module({ controllers: [CustomersController], providers: [CustomersService, Clock], exports: [CustomersService] })
export class CustomersModule {}
