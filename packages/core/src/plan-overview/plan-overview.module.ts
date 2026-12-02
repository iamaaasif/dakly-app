import { Module } from '@nestjs/common';

import { AutomationsModule } from '../automations/automations.module';
import { BillingModule } from '../billing/billing.module';
import { ContactsModule } from '../contacts/contacts.module';
import { TeamModule } from '../team/team.module';
import { UsageModule } from '../usage/usage.module';
import { PlanOverviewController } from './plan-overview.controller';
import { PlanOverviewService } from './plan-overview.service';

@Module({
  imports: [AutomationsModule, BillingModule, UsageModule, ContactsModule, TeamModule],
  controllers: [PlanOverviewController],
  providers: [PlanOverviewService],
})
export class PlanOverviewModule {}
