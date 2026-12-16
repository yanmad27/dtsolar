import { Clock } from '../../core/clock';
import { Module, OnModuleInit } from '@nestjs/common';
import { CUSTOMER_ACTIVITY_FILE_ENTITY, CustomerPermission } from '@dt/shared';
import { FileLinkRegistry } from '../../core/file-links';
import { CustomerActivity } from '../../database/entities/customer-activity.entity';
import { DemoSummariesModule } from '../demo-summaries/demo-summaries.module';
import { SitesModule } from '../sites/sites.module';
import { StageBulkController } from './stage-bulk.controller';
import { StageBulkService } from './stage-bulk.service';
import { ActivitiesController } from './activities.controller';
import { ActivitiesService } from './activities.service';
import { CustomersController } from './customers.controller';
import { CustomersService } from './customers.service';
import { JourneyService } from './journey.service';
import { JourneySuggestionsController } from './journey-suggestions.controller';
import { JourneySuggestionsService } from './journey-suggestions.service';

@Module({
  imports: [DemoSummariesModule, SitesModule], controllers: [CustomersController, ActivitiesController, JourneySuggestionsController, StageBulkController],
  providers: [CustomersService, ActivitiesService, JourneyService, JourneySuggestionsService, StageBulkService, Clock], exports: [CustomersService],
})
export class CustomersModule implements OnModuleInit {
  constructor(private readonly links: FileLinkRegistry) {}
  onModuleInit() {
    // Attachments of an activity: the activity must exist in the caller's org (assertLinkable) AND the caller needs customers:read.
    // canAccess cannot tell read from write, so upload/unlink need files:write + customers:read. For the BUILT-IN roles that pair is held only by
    // OWNER, MANAGER and TECHNICIAN, i.e. the roles that also hold customers:activity_write; a custom role with files:write + customers:read can attach.
    this.links.register(CUSTOMER_ACTIVITY_FILE_ENTITY, CustomerActivity, { canAccess: (u) => u.permissions.includes(CustomerPermission.READ) });
  }
}
