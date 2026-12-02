import { Body, Controller, HttpCode, Inject, Post } from '@nestjs/common';

import {
  changePlanSchema,
  type ChangePlanInput,
  type PlanChangeResult,
} from '@dakly/contracts/billing';

import { RequirePermission } from '../platform/tenancy/access.decorators';
import { CurrentStore } from '../platform/tenancy/current-store.decorator';
import { CurrentUser } from '../platform/tenancy/current-user.decorator';
import { ZodValidationPipe } from '../platform/validation/zod-validation.pipe';
import { BillingService } from './billing.service';

@Controller('billing')
export class SubscriptionController {
  constructor(@Inject(BillingService) private readonly billing: BillingService) {}

  @Post('plan-change')
  @HttpCode(200)
  @RequirePermission('billing.edit')
  changePlan(
    @CurrentStore() storeId: string,
    @CurrentUser() userId: string,
    @Body(new ZodValidationPipe(changePlanSchema)) input: ChangePlanInput,
  ): Promise<PlanChangeResult> {
    return this.billing.schedulePlanChange(storeId, userId, input);
  }

  @Post('cancel')
  @HttpCode(204)
  @RequirePermission('billing.edit')
  cancel(@CurrentStore() storeId: string, @CurrentUser() userId: string): Promise<void> {
    return this.billing.setCancellation(storeId, userId, true);
  }

  @Post('resume')
  @HttpCode(204)
  @RequirePermission('billing.edit')
  resume(@CurrentStore() storeId: string, @CurrentUser() userId: string): Promise<void> {
    return this.billing.setCancellation(storeId, userId, false);
  }
}
