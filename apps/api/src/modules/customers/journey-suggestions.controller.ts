import { Controller, Get, Query } from '@nestjs/common';
import { CustomerPermission, SitePermission } from '@dt/shared';
import { CurrentUser, RequirePermissions, type AuthUser } from '../../common/decorators';
import { JourneySuggestionsService } from './journey-suggestions.service';

@Controller('journey')
export class JourneySuggestionsController {
  constructor(private readonly svc: JourneySuggestionsService) {}

  /** Read-only, derived on request. Needs both customers:read and sites:read (it exposes customer and site data). */
  @Get('suggestions') @RequirePermissions(CustomerPermission.READ, SitePermission.READ)
  list(@CurrentUser() u: AuthUser, @Query() q: { customerId?: string; siteId?: string; limit?: string }) { return this.svc.list(u, q); }
}
