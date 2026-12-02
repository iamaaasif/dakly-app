import { Controller, Get, Inject } from '@nestjs/common';

import type { PlanOverview } from '@dakly/contracts/billing';

import { RequirePermission } from '../platform/tenancy/access.decorators';
import { CurrentStore } from '../platform/tenancy/current-store.decorator';
import { PlanOverviewService } from './plan-overview.service';

@Controller('billing/overview')
export class PlanOverviewController {
  constructor(@Inject(PlanOverviewService) private readonly overview: PlanOverviewService) {}

  @Get()
  @RequirePermission('billing.view')
  current(@CurrentStore() storeId: string): Promise<PlanOverview> {
    return this.overview.overview(storeId);
  }
}
