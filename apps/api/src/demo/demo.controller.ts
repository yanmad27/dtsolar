import { Body, Controller, Get, HttpCode, Param, Patch, Post } from '@nestjs/common';
import { PermissionCode as P } from '@dt/shared';
import { CurrentUser, RequirePermissions, type AuthUser } from '../common/decorators';
import { DemoService } from './demo.service';

/** Transitional controller for the in-memory demo data (all responses are simulated). */
@Controller()
export class DemoController {
  constructor(private readonly demo: DemoService) {}

  @Get('dashboard') @RequirePermissions(P.DASHBOARD_READ)
  dashboard(@CurrentUser() u: AuthUser) { return this.demo.dashboard(u); }

  @Get('customers') @RequirePermissions(P.DASHBOARD_READ)
  customers(@CurrentUser() u: AuthUser) { return this.demo.customers(u); }

  @Get('plants') @RequirePermissions(P.DASHBOARD_READ)
  plants(@CurrentUser() u: AuthUser) { return this.demo.plants(u); }

  @Get('plants/:slug') @RequirePermissions(P.DASHBOARD_READ)
  plant(@CurrentUser() u: AuthUser, @Param('slug') slug: string) { return this.demo.plant(u, slug); }

  @Get('plants/:slug/timeseries') @RequirePermissions(P.DASHBOARD_READ)
  timeseries(@CurrentUser() u: AuthUser, @Param('slug') slug: string) { return this.demo.timeseries(u, slug); }

  @Get('alerts') @RequirePermissions(P.ALERTS_READ)
  alerts(@CurrentUser() u: AuthUser) { return this.demo.alerts(u); }

  @Post('alerts/:id/analysis') @HttpCode(200) @RequirePermissions(P.ALERTS_ANALYZE)
  analysis(@CurrentUser() u: AuthUser, @Param('id') id: string) { return this.demo.analyze(u, id); }

  @Get('tickets') @RequirePermissions(P.TICKETS_READ)
  tickets(@CurrentUser() u: AuthUser) { return this.demo.tickets(u); }

  @Post('tickets') @RequirePermissions(P.TICKETS_WRITE)
  createTicket(@CurrentUser() u: AuthUser, @Body() b: Record<string, string>) { return this.demo.createTicket(u, b); }

  @Patch('tickets/:id') @RequirePermissions(P.TICKETS_WRITE)
  updateTicket(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body() b: Record<string, string>) { return this.demo.updateTicket(u, id, b); }

  @Get('technicians') @RequirePermissions(P.TICKETS_READ)
  technicians(@CurrentUser() u: AuthUser) { return this.demo.technicians(u); }
}
