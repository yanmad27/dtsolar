import { Controller, HttpCode, Post } from '@nestjs/common';
import { MonitoringPermission as P, type DemoScenarioResetResult } from '@dt/shared';
import { CurrentUser, RequirePermissions, type AuthUser } from '../../common/decorators';
import { DemoScenarioService } from './demo-scenario.service';

@Controller('demo/scenario')
export class DemoScenarioController {
  constructor(private readonly scenario: DemoScenarioService) {}

  /** Same permission as the Settings "Công cụ demo" simulate tool. 404 for a non-demo org or a missing scenario. */
  @Post('reset') @HttpCode(200) @RequirePermissions(P.SIMULATE)
  reset(@CurrentUser() u: AuthUser): Promise<DemoScenarioResetResult> { return this.scenario.reset(u); }
}
