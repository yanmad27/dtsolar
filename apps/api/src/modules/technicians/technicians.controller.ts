import { Body, Controller, Get, Post } from '@nestjs/common';
import { PermissionCode, TechnicianPermission, type CreateTechnicianResponse, type TechnicianDto } from '@dt/shared';
import { CurrentUser, RequirePermissions, type AuthUser } from '../../common/decorators';
import { CreateTechnicianDto } from './technicians.dto';
import { TechniciansService } from './technicians.service';

@Controller('technicians')
export class TechniciansController {
  constructor(private readonly technicians: TechniciansService) {}

  @Get() @RequirePermissions(PermissionCode.TICKETS_READ)
  list(@CurrentUser() u: AuthUser): Promise<TechnicianDto[]> { return this.technicians.list(u); }

  @Post() @RequirePermissions(TechnicianPermission.WRITE)
  create(@CurrentUser() u: AuthUser, @Body() dto: CreateTechnicianDto): Promise<CreateTechnicianResponse> { return this.technicians.create(u, dto); }
}
