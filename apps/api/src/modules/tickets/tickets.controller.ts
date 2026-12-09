import { Body, Controller, Get, HttpCode, Param, Patch, Post, Query, Res } from '@nestjs/common';
import type { Response } from 'express';
import { PermissionCode as P, type TicketDetailDto, type TicketDto, type TicketListResponse } from '@dt/shared';
import { CurrentUser, RequirePermissions, type AuthUser } from '../../common/decorators';
import { ChangeStatusDto, CreateTicketDto, ListTicketsQuery, UpdateTicketDto } from './tickets.dto';
import { TicketsService } from './tickets.service';

@Controller('tickets')
export class TicketsController {
  constructor(private readonly tickets: TicketsService) {}

  @Get() @RequirePermissions(P.TICKETS_READ)
  list(@CurrentUser() u: AuthUser, @Query() q: ListTicketsQuery): Promise<TicketListResponse> { return this.tickets.list(u, q); }

  /** 201 for a new ticket; 200 with the existing one when the alert already has an open ticket (idempotent). */
  @Post() @RequirePermissions(P.TICKETS_WRITE)
  async create(@CurrentUser() u: AuthUser, @Body() dto: CreateTicketDto, @Res({ passthrough: true }) res: Response): Promise<TicketDto> {
    const { ticket, created } = await this.tickets.create(u, dto);
    res.status(created ? 201 : 200);
    return ticket;
  }

  @Get(':id') @RequirePermissions(P.TICKETS_READ)
  get(@CurrentUser() u: AuthUser, @Param('id') id: string): Promise<TicketDetailDto> { return this.tickets.get(u, id); }

  @Patch(':id') @RequirePermissions(P.TICKETS_WRITE)
  update(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body() dto: UpdateTicketDto): Promise<TicketDto> { return this.tickets.update(u, id, dto); }

  @Post(':id/status') @HttpCode(200) @RequirePermissions(P.TICKETS_WRITE)
  status(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body() dto: ChangeStatusDto): Promise<TicketDto> { return this.tickets.changeStatus(u, id, dto); }
}
