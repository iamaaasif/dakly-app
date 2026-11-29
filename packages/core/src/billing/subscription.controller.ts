import { Body, Controller, HttpCode, Inject, Post } from '@nestjs/common';

import { changePlanSchema, type ChangePlanInput } from '@dakly/contracts/billing';

import { AuditService } from '../audit/audit.service';
import { RequirePermission } from '../platform/tenancy/access.decorators';
import { CurrentStore } from '../platform/tenancy/current-store.decorator';
import { CurrentUser } from '../platform/tenancy/current-user.decorator';
import { ZodValidationPipe } from '../platform/validation/zod-validation.pipe';
import { BillingService } from './billing.service';

@Controller('billing')
export class SubscriptionController {
  constructor(
    @Inject(BillingService) private readonly billing: BillingService,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  @Post('plan-change')
  @HttpCode(204)
  @RequirePermission('billing.edit')
  async changePlan(
    @CurrentStore() storeId: string,
    @CurrentUser() userId: string,
    @Body(new ZodValidationPipe(changePlanSchema)) input: ChangePlanInput,
  ): Promise<void> {
    const { subscriptionId } = await this.billing.schedulePlanChange(storeId, input.planCode);
    await this.record(storeId, userId, subscriptionId, 'subscription.plan_change_scheduled');
  }

  @Post('cancel')
  @HttpCode(204)
  @RequirePermission('billing.edit')
  async cancel(@CurrentStore() storeId: string, @CurrentUser() userId: string): Promise<void> {
    const { subscriptionId } = await this.billing.setCancellation(storeId, true);
    await this.record(storeId, userId, subscriptionId, 'subscription.cancellation_scheduled');
  }

  @Post('resume')
  @HttpCode(204)
  @RequirePermission('billing.edit')
  async resume(@CurrentStore() storeId: string, @CurrentUser() userId: string): Promise<void> {
    const { subscriptionId } = await this.billing.setCancellation(storeId, false);
    await this.record(storeId, userId, subscriptionId, 'subscription.cancellation_removed');
  }

  private record(storeId: string, userId: string, subscriptionId: string, action: string) {
    return this.audit.record(storeId, {
      actor: { kind: 'user', userId },
      action,
      entityType: 'subscription',
      entityId: subscriptionId,
    });
  }
}
