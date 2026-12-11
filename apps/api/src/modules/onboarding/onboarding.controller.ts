import { Body, Controller, Get, HttpCode, Patch, Post } from '@nestjs/common';
import type { OnboardingDto } from '@dt/shared';
import { AuthOnly, CurrentUser, type AuthUser } from '../../common/decorators';
import { OnboardingEventDto, UpdateOnboardingDto } from './onboarding.dto';
import { OnboardingService } from './onboarding.service';

/** Per-user progress: no ids in the routes, organization and user come only from the JWT. */
@Controller('onboarding')
export class OnboardingController {
  constructor(private readonly onboarding: OnboardingService) {}

  @Get() @AuthOnly()
  get(@CurrentUser() u: AuthUser): Promise<OnboardingDto> { return this.onboarding.get(u); }

  @Patch() @AuthOnly()
  update(@CurrentUser() u: AuthUser, @Body() dto: UpdateOnboardingDto): Promise<OnboardingDto> { return this.onboarding.update(u, dto); }

  @Post('events') @AuthOnly() @HttpCode(204)
  async event(@CurrentUser() u: AuthUser, @Body() dto: OnboardingEventDto): Promise<void> { await this.onboarding.recordEvent(u, dto.event); }
}
