import { Body, Controller, Get, Param, Patch, Post } from '@nestjs/common';
import { PermissionCode as P } from '@dt/shared';
import { CurrentUser, RequirePermissions, type AuthUser } from '../common/decorators';
import { DemoService } from './demo.service';

/** Transitional controller for the in-memory demo data (all responses are simulated). */
@Controller()
export class DemoController {
  constructor(private readonly demo: DemoService) {}

  @Get('tickets') @RequirePermissions(P.TICKETS_READ)
  tickets(@CurrentUser() u: AuthUser) { return this.demo.tickets(u); }

  @Post('tickets') @RequirePermissions(P.TICKETS_WRITE)
  createTicket(@CurrentUser() u: AuthUser, @Body() b: Record<string, string>) { return this.demo.createTicket(u, b); }

  @Patch('tickets/:id') @RequirePermissions(P.TICKETS_WRITE)
  updateTicket(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body() b: Record<string, string>) { return this.demo.updateTicket(u, id, b); }

  @Get('technicians') @RequirePermissions(P.TICKETS_READ)
  technicians(@CurrentUser() u: AuthUser) { return this.demo.technicians(u); }
}
