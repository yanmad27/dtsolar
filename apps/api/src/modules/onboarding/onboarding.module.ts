import { Module } from '@nestjs/common';
import { OnboardingController } from './onboarding.controller';
import { OnboardingService } from './onboarding.service';

/** GET/PATCH /onboarding and POST /onboarding/events. Checklist is derived from real org data (read-only queries). */
@Module({ controllers: [OnboardingController], providers: [OnboardingService] })
export class OnboardingModule {}
