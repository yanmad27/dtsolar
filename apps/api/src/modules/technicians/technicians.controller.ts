import { Body, Controller, Get, Header, Post } from '@nestjs/common';
import { PermissionCode, TechnicianPermission, type CreateTechnicianResponse, type TechnicianDto } from '@dt/shared';
import { CurrentUser, RequirePermissions, type AuthUser } from '../../common/decorators';
import { CreateTechnicianDto } from './technicians.dto';
import { TechniciansService } from './technicians.service';

@Controller('technicians')
export class TechniciansController {
  constructor(private readonly technicians: TechniciansService) {}

  @Get() @RequirePermissions(PermissionCode.TICKETS_READ)
  list(@CurrentUser() u: AuthUser): Promise<TechnicianDto[]> { return this.technicians.list(u); }

  /** The response carries the one-time temporary password: never cacheable. */
  @Post() @Header('Cache-Control', 'no-store') @RequirePermissions(TechnicianPermission.WRITE)
  create(@CurrentUser() u: AuthUser, @Body() dto: CreateTechnicianDto): Promise<CreateTechnicianResponse> { return this.technicians.create(u, dto); }
}
