import { Module } from '@nestjs/common';
import { MaintenanceController } from './maintenance.controller';
import { MaintenanceQueueService } from './maintenance-queue.service';

@Module({ controllers: [MaintenanceController], providers: [MaintenanceQueueService], exports: [MaintenanceQueueService] })
export class MaintenanceModule {}
