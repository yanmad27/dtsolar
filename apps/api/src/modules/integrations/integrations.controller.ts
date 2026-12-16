import { Body, Controller, Get, HttpCode, Param, Patch, Post, Query, Res, UseGuards } from '@nestjs/common';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import type { Response } from 'express';
import { SitePermission, MonitoringPermission } from '@dt/shared';
import { CurrentUser, Public, RequirePermissions, type AuthUser } from '../../common/decorators';
import { appError } from '../../core/errors';
import { INTEGRATION_BRANDS } from './brands';
import { CreateIntegrationDto, ImportReadingsDto, IntegrationConfigDto, IntegrationCredentialsDto, IntegrationEnabledDto } from './integrations.dto';
import { VendorError } from './vendor-http';
import { IntegrationsService } from './integrations.service';
import { IntegrationsQueue } from './integrations.queue';
import { SolaxOauthService } from './solax-oauth.service';

@Controller('integrations')
export class IntegrationsController {
  constructor(private readonly service: IntegrationsService, private readonly queue: IntegrationsQueue, private readonly solax: SolaxOauthService) {}
  @Get('brands') @RequirePermissions(SitePermission.READ)
  brands() { return INTEGRATION_BRANDS; }
  @Get() @RequirePermissions(SitePermission.READ)
  list(@CurrentUser() u: AuthUser) { return this.service.list(u); }
  @Post() @RequirePermissions(SitePermission.WRITE)
  create(@CurrentUser() u: AuthUser, @Body() dto: CreateIntegrationDto) { return this.service.create(u, dto); }
  @Patch(':id') @HttpCode(204) @RequirePermissions(SitePermission.WRITE)
  enabled(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body() dto: IntegrationEnabledDto) { return this.service.setEnabled(u, id, dto.enabled); }
  @Patch(':id/credentials') @HttpCode(204) @RequirePermissions(SitePermission.WRITE)
  credentials(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body() dto: IntegrationCredentialsDto) { return this.service.credentials(u, id, dto.credentials); }
  @Patch(':id/config') @HttpCode(204) @RequirePermissions(SitePermission.WRITE)
  config(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body() dto: IntegrationConfigDto) { return this.service.configure(u, id, dto.config, dto.externalPlantId); }
  @Post(':id/sync') @HttpCode(202) @RequirePermissions(SitePermission.WRITE)
  async sync(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    const c = await this.service.owned(u.organizationId, id);
    if (!c.enabled || c.mode !== 'native') throw appError('CONFLICT', 'Chỉ đồng bộ kết nối API trực tiếp đang hoạt động');
    return { jobId: await this.queue.sync(u, id) };
  }
  @Post(':id/solax/authorize') @HttpCode(200) @RequirePermissions(SitePermission.WRITE)
  solaxAuthorize(@CurrentUser() u: AuthUser, @Param('id') id: string) { return this.solax.authorize(u, id); }
  /** Browser redirect from SolaX. Public (no JWT) but gated by a single-use Redis state; always answers 302 to a server-built relative path. */
  @UseGuards(ThrottlerGuard) @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Public() @Get('solax/oauth/callback')
  async solaxCallback(@Query('code') code: unknown, @Query('state') state: unknown, @Query('error_code') errorCode: unknown, @Query('error') error: unknown, @Res() res: Response): Promise<void> {
    // SolaX values are only tested for presence, never echoed.
    const to = await this.solax.callback(code, state, !code && (errorCode !== undefined || error !== undefined));
    res.setHeader('Cache-Control', 'no-store').setHeader('Referrer-Policy', 'no-referrer').redirect(302, to);
  }
  @Post(':id/readings') @HttpCode(200) @RequirePermissions(SitePermission.WRITE, MonitoringPermission.READ)
  async import(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body() dto: ImportReadingsDto) {
    try { return await this.service.ingest(u.organizationId, id, dto.readings); }
    catch (e) { if (e instanceof VendorError) throw appError('VALIDATION', e.message); throw e; }
  }
}
