import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Query } from '@nestjs/common';
import { CustomerActivityPermission as AP, CustomerPermission as P } from '@dt/shared';
import { CurrentUser, RequirePermissions, type AuthUser } from '../../common/decorators';
import { PageQuery } from '../../core/pagination';
import { CreateActivityDto, UpdateActivityDto } from './activities.dto';
import { ActivitiesService } from './activities.service';
import { JourneyService } from './journey.service';

/** Activity log + journey of one customer. Reads need `customers:read`; writes `customers:activity_write`. */
@Controller('customers/:customerId')
export class ActivitiesController {
  constructor(private readonly activities: ActivitiesService, private readonly journey: JourneyService) {}

  @Get('journey') @RequirePermissions(P.READ)
  getJourney(@CurrentUser() u: AuthUser, @Param('customerId') customerId: string) { return this.journey.get(u, customerId); }

  @Get('activities') @RequirePermissions(P.READ)
  list(@CurrentUser() u: AuthUser, @Param('customerId') customerId: string, @Query() q: PageQuery) { return this.activities.list(u, customerId, q); }

  @Post('activities') @RequirePermissions(AP.WRITE)
  create(@CurrentUser() u: AuthUser, @Param('customerId') customerId: string, @Body() dto: CreateActivityDto) { return this.activities.create(u, customerId, dto); }

  @Patch('activities/:id') @RequirePermissions(AP.WRITE)
  update(@CurrentUser() u: AuthUser, @Param('customerId') customerId: string, @Param('id') id: string, @Body() dto: UpdateActivityDto) { return this.activities.update(u, customerId, id, dto); }

  @Delete('activities/:id') @HttpCode(204) @RequirePermissions(AP.WRITE)
  async remove(@CurrentUser() u: AuthUser, @Param('customerId') customerId: string, @Param('id') id: string) { await this.activities.remove(u, customerId, id); }
}
