import {
  Controller,
  Get,
  HttpCode,
  Inject,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
} from '@nestjs/common';

import {
  type CustomerInsightsQuery,
  customerInsightsQuerySchema,
  type CustomerInsightsResponse,
  type InsightCampaignAudience,
} from '@dakly/contracts/customer-insights';
import type { StoreAccess } from '@dakly/contracts/team';

import { RequirePermission } from '../platform/tenancy/access.decorators';
import { CurrentAccess } from '../platform/tenancy/current-access.decorator';
import { CurrentStore } from '../platform/tenancy/current-store.decorator';
import { CurrentUser } from '../platform/tenancy/current-user.decorator';
import { ZodValidationPipe } from '../platform/validation/zod-validation.pipe';
import { CustomerInsightCampaignService } from './customer-insight-campaign.service';
import { CustomerInsightsService } from './customer-insights.service';

@Controller('customer-insights')
export class CustomerInsightsController {
  constructor(
    @Inject(CustomerInsightsService) private readonly insights: CustomerInsightsService,
    @Inject(CustomerInsightCampaignService)
    private readonly campaigns: CustomerInsightCampaignService,
  ) {}

  @Get()
  @RequirePermission('customers.view')
  list(
    @CurrentStore() storeId: string,
    @Query(new ZodValidationPipe(customerInsightsQuerySchema)) query: CustomerInsightsQuery,
  ): Promise<CustomerInsightsResponse> {
    return this.insights.list(storeId, query.source);
  }

  @Post(':insightId/campaign-audience')
  @RequirePermission('campaigns.edit')
  campaignAudience(
    @CurrentStore() storeId: string,
    @CurrentUser() userId: string,
    @CurrentAccess() access: StoreAccess,
    @Param('insightId', ParseUUIDPipe) insightId: string,
  ): Promise<InsightCampaignAudience> {
    return this.campaigns.prepare(storeId, insightId, { userId, access });
  }

  // "Not useful": the hide survives nightly rebuilds.
  @Post(':insightId/hide')
  @HttpCode(204)
  @RequirePermission('customers.view')
  hide(
    @CurrentStore() storeId: string,
    @CurrentUser() userId: string,
    @Param('insightId', ParseUUIDPipe) insightId: string,
  ): Promise<void> {
    return this.insights.hide(storeId, userId, insightId);
  }
}
