import { Body, Controller, Param, Post } from '@nestjs/common';
import { SiteStagePermission as SP } from '@dt/shared';
import { CurrentUser, RequirePermissions, type AuthUser } from '../../common/decorators';
import { BulkStageTransitionDto } from './stage-bulk.dto';
import { StageBulkService } from './stage-bulk.service';

/** Stage change of several sites of one customer. `logActivity` additionally needs `customers:activity_write`. */
@Controller('customers/:customerId/stage-transitions')
export class StageBulkController {
  constructor(private readonly bulk: StageBulkService) {}

  @Post() @RequirePermissions(SP.WRITE)
  transition(@CurrentUser() u: AuthUser, @Param('customerId') customerId: string, @Body() dto: BulkStageTransitionDto) { return this.bulk.transition(u, customerId, dto); }
}
