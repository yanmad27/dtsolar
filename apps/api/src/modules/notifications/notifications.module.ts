import { Module } from '@nestjs/common';
import { Clock } from '../../core/clock';
import { NotificationsController } from './notifications.controller';
import { NotificationsService } from './notifications.service';

@Module({ controllers: [NotificationsController], providers: [NotificationsService, Clock] })
export class NotificationsModule {}
