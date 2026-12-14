import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Query } from '@nestjs/common';
import { SitePermission as P, SiteStagePermission as SP } from '@dt/shared';
import { CurrentUser, RequirePermissions, type AuthUser } from '../../common/decorators';
import { StageHistoryService } from './stage-history.service';
import { StageTransitionDto } from './stage-history.dto';
import { CreateSiteDto, ListSitesQuery, UpdateSiteDto } from './sites.dto';
import { SitesService } from './sites.service';

@Controller('sites')
export class SitesController {
  constructor(private readonly sites: SitesService, private readonly stages: StageHistoryService) {}

  @Get() @RequirePermissions(P.READ)
  list(@CurrentUser() u: AuthUser, @Query() q: ListSitesQuery) { return this.sites.list(u, q); }

  @Get(':id') @RequirePermissions(P.READ)
  get(@CurrentUser() u: AuthUser, @Param('id') id: string) { return this.sites.get(u, id); }

  @Post() @RequirePermissions(P.WRITE)
  create(@CurrentUser() u: AuthUser, @Body() dto: CreateSiteDto) { return this.sites.create(u, dto); }

  @Get(':id/stage-history') @RequirePermissions(P.READ)
  stageHistory(@CurrentUser() u: AuthUser, @Param('id') id: string) { return this.stages.list(u, id); }

  @Post(':id/stage-transitions') @RequirePermissions(SP.WRITE)
  transition(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body() dto: StageTransitionDto) { return this.stages.transition(u, id, dto); }

  @Post(':id/publish') @HttpCode(200) @RequirePermissions(P.WRITE)
  publish(@CurrentUser() u: AuthUser, @Param('id') id: string) { return this.sites.publish(u, id); }

  @Patch(':id') @RequirePermissions(P.WRITE)
  update(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body() dto: UpdateSiteDto) { return this.sites.update(u, id, dto); }

  @Delete(':id') @HttpCode(204) @RequirePermissions(P.WRITE)
  async remove(@CurrentUser() u: AuthUser, @Param('id') id: string) { await this.sites.remove(u, id); }
}
