import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Query } from '@nestjs/common';
import { CustomerPermission as P } from '@dt/shared';
import { CurrentUser, RequirePermissions, type AuthUser } from '../../common/decorators';
import { CreateCustomerDto, ListCustomersQuery, UpdateCustomerDto } from './customers.dto';
import { CustomersService } from './customers.service';

@Controller('customers')
export class CustomersController {
  constructor(private readonly customers: CustomersService) {}

  @Get() @RequirePermissions(P.READ)
  list(@CurrentUser() u: AuthUser, @Query() q: ListCustomersQuery) { return this.customers.list(u, q); }

  @Get(':id') @RequirePermissions(P.READ)
  get(@CurrentUser() u: AuthUser, @Param('id') id: string) { return this.customers.get(u, id); }

  @Post() @RequirePermissions(P.WRITE)
  create(@CurrentUser() u: AuthUser, @Body() dto: CreateCustomerDto) { return this.customers.create(u, dto); }

  @Patch(':id') @RequirePermissions(P.WRITE)
  update(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body() dto: UpdateCustomerDto) { return this.customers.update(u, id, dto); }

  @Post(':id/restore') @HttpCode(200) @RequirePermissions(P.WRITE)
  restore(@CurrentUser() u: AuthUser, @Param('id') id: string) { return this.customers.restore(u, id); }

  @Delete(':id') @HttpCode(204) @RequirePermissions(P.WRITE)
  async remove(@CurrentUser() u: AuthUser, @Param('id') id: string) { await this.customers.remove(u, id); }
}
