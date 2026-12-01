import { Inject, Injectable } from '@nestjs/common';

import {
  addSubscriptionVat,
  subscriptionVatBasisPoints,
  type PlanOverview,
  type UsageMeter,
} from '@dakly/contracts/billing';

import { AutomationsService } from '../automations/automations.service';
import { BillingService } from '../billing/billing.service';
import { ContactListService } from '../contacts/contact-list.service';
import { MembersService } from '../team/members.service';
import { UsageService } from '../usage/usage.service';

const aiMeters = ['ai_conversation', 'ai_content', 'ai_ask'] as const;

@Injectable()
export class PlanOverviewService {
  constructor(
    @Inject(BillingService) private readonly billing: BillingService,
    @Inject(UsageService) private readonly usage: UsageService,
    @Inject(ContactListService) private readonly contacts: ContactListService,
    @Inject(MembersService) private readonly members: MembersService,
    @Inject(AutomationsService) private readonly automations: AutomationsService,
  ) {}

  async overview(storeId: string): Promise<PlanOverview> {
    const subscription = await this.billing.currentSubscription(storeId);
    const meters: UsageMeter[] = [
      {
        key: 'customers',
        used: (await this.contacts.counts(storeId)).all,
        allowance: subscription.limits.customers ?? 0,
      },
      {
        key: 'seats',
        used: await this.members.seatsUsed(storeId),
        allowance: subscription.limits.seats ?? 0,
      },
      {
        key: 'automations',
        used: await this.automations.countActive(storeId),
        // No plan caps automations; a plan that sets a limit later is shown as a normal meter.
        allowance: subscription.limits.automations ?? 0,
        isUnlimited: subscription.limits.automations === undefined,
      },
    ];
    for (const key of aiMeters) {
      const { allowance, remaining } = await this.usage.summary(storeId, key);
      meters.push({ key, used: allowance - remaining, allowance });
    }
    return {
      planCode: subscription.planCode,
      planName: subscription.planName,
      status: subscription.status,
      billingCycle: subscription.billingCycle,
      pricePoisha: subscription.pricePoisha,
      vatRateBasisPoints: subscriptionVatBasisPoints,
      nextBillPoisha: addSubscriptionVat(subscription.pricePoisha),
      trialEndsAt: subscription.trialEndsAt?.toISOString() ?? null,
      periodStart: subscription.currentPeriodStart.toISOString(),
      periodEnd: subscription.currentPeriodEnd.toISOString(),
      isCancellationScheduled: subscription.isCancellationScheduled,
      pendingPlanName: subscription.pendingPlanName,
      pendingBillingCycle: subscription.pendingBillingCycle,
      renewalMethod: subscription.renewalMethod,
      usage: meters,
      aiCredits: await this.usage.aiCredits(storeId, subscription.currentPeriodEnd),
    };
  }
}
