import { Inject, Injectable } from '@nestjs/common';

import {
  shopBillingEditRoles,
  type ShopBillingChange,
  type ShopBillingQuery,
  type ShopBillingResponse,
} from '@dakly/contracts/admin-shop-billing';

import { BillingService } from '../billing/billing.service';
import { InvoicesService } from '../invoices/invoices.service';
import { PaymentsService } from '../payments/payments.service';
import { StoreTransaction } from '../platform/database/store-transaction';
import { AppError } from '../platform/errors/app-error';
import { StoresService } from '../stores/stores.service';
import { StaffAuditService } from './staff-audit.service';
import type { StaffRequest } from './staff.guard';
import { SupportAuditService } from './support-audit.service';
import { SupportService } from './support.service';

type Staff = StaffRequest['staff'];
const PAGE_SIZE = 20;

@Injectable()
export class ShopBillingService {
  constructor(
    @Inject(BillingService) private readonly billing: BillingService,
    @Inject(InvoicesService) private readonly invoices: InvoicesService,
    @Inject(PaymentsService) private readonly payments: PaymentsService,
    @Inject(StoresService) private readonly stores: StoresService,
    @Inject(StoreTransaction) private readonly transaction: StoreTransaction,
    @Inject(StaffAuditService) private readonly staffAudit: StaffAuditService,
    @Inject(SupportAuditService) private readonly audit: SupportAuditService,
    @Inject(SupportService) private readonly support: SupportService,
  ) {}

  view(
    staff: Staff,
    storeId: string,
    query: ShopBillingQuery,
    ip: string,
  ): Promise<ShopBillingResponse> {
    return this.transaction.run(storeId, async () => {
      const status = await this.stores.status(storeId);
      await this.support.authorizeShopBilling(storeId, staff);
      await this.staffAudit.recordForStore(storeId, {
        actor: { kind: 'staff', staffUserId: staff.id },
        action: 'shop.billing_viewed',
        targetType: 'store',
        targetId: storeId,
        reason: 'Viewed shop billing history',
        ip,
      });
      const subscription = await this.billing.shopBillingSubscription(storeId);
      const canChange = status !== 'closing' && shopBillingEditRoles.includes(staff.role);
      const offered = canChange ? await this.billing.publicPlans() : [];
      const invoices = await this.invoices.list(storeId, {
        limit: PAGE_SIZE,
        cursor: query.invoiceCursor,
      });
      const payments = await this.payments.billingHistory(storeId, PAGE_SIZE, query.paymentCursor);
      return {
        canChange,
        subscription,
        plans: offered.map(({ code, name }) => ({ code, name })),
        invoices,
        payments,
      };
    });
  }

  change(staff: Staff, storeId: string, input: ShopBillingChange, ip: string) {
    return this.transaction.runLocked(storeId, async () => {
      await this.support.authorizeShopBilling(storeId, staff, true);
      if ((await this.stores.status(storeId)) === 'closing')
        throw new AppError('SHOP_BILLING_STORE_CLOSING', {
          status: 409,
          message: 'Billing changes are unavailable while the shop is closing',
        });
      const record = async (id: string, action: string, details: Record<string, unknown>) => {
        // Wait for in-flight verification to commit even if the checkout deadline passed.
        if (await this.payments.hasUnappliedSubscriptionPayment(storeId))
          throw new AppError('SHOP_BILLING_CHECKOUT_OPEN', {
            status: 409,
            message: 'A subscription payment is in progress. Try again after it clears.',
          });
        await this.audit.record(storeId, {
          id,
          actor: { kind: 'staff', staffUserId: staff.id },
          action,
          reason: input.reason,
          ip,
          entityType: 'subscription',
          details,
        });
      };
      if (input.kind === 'trial') {
        await this.billing.extendStaffTrial(
          storeId,
          new Date(input.trialEndsAt),
          (id, previous, next) =>
            record(id, 'subscription.trial_extended', {
              previousTrialEnd: previous.toISOString(),
              trialEndsAt: next.toISOString(),
            }),
        );
      } else {
        await this.billing.scheduleStaffPlanChange(storeId, input.planCode, (id, change) =>
          record(id, 'subscription.plan_change_scheduled', {
            planCode: input.planCode,
            pendingBillingCycle: change.pendingBillingCycle,
            effectiveAt: change.effectiveAt,
          }),
        );
      }
      return { updated: true };
    });
  }
}
