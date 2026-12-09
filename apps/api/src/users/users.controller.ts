import { Controller, Get, Param } from '@nestjs/common';
import { PermissionCode } from '@dt/shared';
import { CurrentUser, RequirePermissions, type AuthUser } from '../common/decorators';
import { UsersService } from './users.service';

@Controller('users')
export class UsersController {
  constructor(private readonly users: UsersService) {}

  @Get() @RequirePermissions(PermissionCode.USERS_READ)
  list(@CurrentUser() u: AuthUser) {
    return this.users.list(u.organizationId);
  }

  @Get(':id') @RequirePermissions(PermissionCode.USERS_READ)
  get(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    return this.users.get(u.organizationId, id);
  }
}
