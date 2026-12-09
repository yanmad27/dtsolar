import { Controller, Get, HttpCode, Param, Post } from '@nestjs/common';
import { AlertPermission, type AlertSeenResponse, type NotificationsResponse } from '@dt/shared';
import { CurrentUser, RequirePermissions, type AuthUser } from '../../common/decorators';
import { NotificationsService } from './notifications.service';

@Controller()
export class NotificationsController {
  constructor(private readonly notifications: NotificationsService) {}

  @Get('notifications') @RequirePermissions(AlertPermission.READ)
  list(@CurrentUser() u: AuthUser): Promise<NotificationsResponse> { return this.notifications.list(u); }

  @Post('alerts/:id/seen') @HttpCode(200) @RequirePermissions(AlertPermission.READ)
  seen(@CurrentUser() u: AuthUser, @Param('id') id: string): Promise<AlertSeenResponse> { return this.notifications.markSeen(u, id); }
}
