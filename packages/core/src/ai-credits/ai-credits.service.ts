import { randomUUID } from 'node:crypto';

import { Inject, Injectable, Logger } from '@nestjs/common';

import {
  updateAiCreditPackPriceSchema,
  type UpdateAiCreditPackPriceInput,
} from '@dakly/contracts/admin-pricing';
import type {
  AiCreditPack,
  AiCreditPacksResponse,
  AiTopUpRefundBlock,
  AiCreditPurchase,
  AiCreditQuote,
  AiCreditQuoteInput,
  StartAiCreditPurchaseInput,
} from '@dakly/contracts/ai-credits';
import { aiTopUpPricing } from '@dakly/contracts/pricing';

import { StaffAlertsService } from '../admin/staff-alerts.service';
import { InvoicesService } from '../invoices/invoices.service';
import { BillingPaymentStartService } from '../payments/billing-payment-start.service';
import { PaymentsService } from '../payments/payments.service';
import { Clock } from '../platform/clock';
import { loadEnv } from '../platform/config/env';
import { StoreTransaction } from '../platform/database/store-transaction';
import { MINUTE_MS } from '../platform/time';
import { AiCreditPackPricesRepository } from './ai-credit-pack-prices.repository';
import { AiCreditPoolService } from './ai-credit-pool.service';
import { priceTopUp } from './ai-credit-quote';
import { aiTopUpRefundBlock } from './ai-credit-refund';
import { aiCreditsError, aiTopUpRefundNotAllowed } from './ai-credits.errors';
import { AiCreditsRepository } from './ai-credits.repository';

type Purchase = NonNullable<Awaited<ReturnType<AiCreditsRepository['findPurchase']>>>;

const pricing = aiTopUpPricing;

@Injectable()
export class AiCreditsService {
  constructor(
    @Inject(AiCreditsRepository) private readonly repository: AiCreditsRepository,
    @Inject(PaymentsService) private readonly payments: PaymentsService,
    @Inject(BillingPaymentStartService) private readonly paymentStart: BillingPaymentStartService,
    @Inject(StoreTransaction) private readonly transaction: StoreTransaction,
    @Inject(Clock) private readonly clock: Clock,
    @Inject(AiCreditPoolService) private readonly pool: AiCreditPoolService,
    @Inject(InvoicesService) private readonly invoices: InvoicesService,
    @Inject(StaffAlertsService) private readonly alerts: StaffAlertsService,
    @Inject(AiCreditPackPricesRepository) private readonly packPrices: AiCreditPackPricesRepository,
  ) {}

  private readonly logger = new Logger(AiCreditsService.name);

  async listPacks(): Promise<AiCreditPacksResponse> {
    return {
      packs: await this.effectivePacks(),
      custom: { ...pricing.custom },
      vatRateBasisPoints: pricing.vatRateBasisPoints,
      gateways: [...pricing.enabledGateways],
    };
  }

  private async effectivePacks(): Promise<AiCreditPack[]> {
    const overrides = await this.packPrices.read(pricing.packs.map((pack) => pack.id));
    const priceSchema = updateAiCreditPackPriceSchema.shape.pricePoisha;
    return pricing.packs.map((pack) => ({
      ...pack,
      pricePoisha: overrides.has(pack.id)
        ? priceSchema.parse(overrides.get(pack.id))
        : pack.pricePoisha,
    }));
  }

  async updatePackPrice(input: {
    auditId: string;
    staffUserId: string;
    packId: string;
    change: UpdateAiCreditPackPriceInput;
    ip: string;
  }): Promise<AiCreditPack> {
    const pack = pricing.packs.find((candidate) => candidate.id === input.packId);
    if (!pack) throw aiCreditsError('AI_TOP_UP_PACK_NOT_FOUND');
    await this.packPrices.change({ ...input, defaultPricePoisha: pack.pricePoisha });
    return { ...pack, pricePoisha: input.change.pricePoisha };
  }

  async quote(storeId: string, input: AiCreditQuoteInput): Promise<AiCreditQuote> {
    const packPricing =
      'packId' in input ? { ...pricing, packs: await this.effectivePacks() } : pricing;
    const price = priceTopUp(input, packPricing);
    const now = this.clock.now();
    const row = await this.repository.insertQuote(storeId, {
      id: randomUUID(),
      ...price,
      expiresAt: new Date(now.getTime() + pricing.quoteValidMinutes * MINUTE_MS),
      createdAt: now,
    });
    return {
      quoteId: row.id,
      subtotalPoisha: row.subtotalPoisha,
      vatPoisha: row.vatPoisha,
      totalPoisha: row.totalPoisha,
      credits: row.credits,
      expiresAt: row.expiresAt.toISOString(),
    };
  }

  // The payment copies its numbers from the stored quote, so the request cannot change the price.
  // A second call for the same quote returns the same purchase.
  async startPurchase(
    storeId: string,
    input: StartAiCreditPurchaseInput,
  ): Promise<AiCreditPurchase> {
    this.payments.requireAvailableGateway(input.gateway);
    const purchase = await this.transaction.run(storeId, async () => {
      const existing = await this.repository.findPurchaseByQuote(storeId, input.quoteId);
      if (existing) return existing;
      const quote = await this.repository.findQuote(storeId, input.quoteId);
      if (!quote) throw aiCreditsError('AI_TOP_UP_QUOTE_NOT_FOUND');
      const now = this.clock.now();
      if (quote.expiresAt <= now) throw aiCreditsError('AI_TOP_UP_QUOTE_EXPIRED');
      const intent = await this.payments.create(storeId, {
        flow: 'billing',
        purpose: 'ai_top_up',
        gateway: input.gateway,
        amountPoisha: quote.totalPoisha,
        expiresAt: quote.expiresAt,
      });
      return this.repository.insertPurchase(storeId, {
        id: randomUUID(),
        quoteId: quote.id,
        paymentIntentId: intent.id,
        gateway: input.gateway,
        credits: quote.credits,
        totalPoisha: quote.totalPoisha,
        createdAt: now,
        updatedAt: now,
      });
    });
    return this.toPurchase(storeId, await this.openPayment(storeId, purchase));
  }

  async balance(storeId: string): Promise<number> {
    return this.pool.balance(storeId);
  }

  // Runs for every succeeded payment and ignores the ones that are not top-ups. Under the purchase
  // row lock, the grant and the invoice are written together, so a second run finds the purchase
  // already granted and does nothing. A payment that differs from the quote is never granted;
  // staff are told after the transaction ends.
  async settle(storeId: string, paymentIntentId: string): Promise<void> {
    const mismatch = await this.transaction.run(storeId, async () => {
      const purchase = await this.repository.lockPurchaseByIntent(storeId, paymentIntentId);
      if (!purchase || purchase.grantedAt) return;
      const payment = await this.payments.succeededAiTopUpPayment(storeId, paymentIntentId);
      if (!payment) return;
      if (payment.amountPoisha !== purchase.totalPoisha || payment.currency !== 'BDT')
        return { paidPoisha: payment.amountPoisha, duePoisha: purchase.totalPoisha };
      await this.grant(storeId, purchase);
    });
    if (mismatch) {
      this.logger.warn(`AI top-up payment ${paymentIntentId} differs from its quote`);
      await this.alerts.notify(
        `ai-top-up-mismatch-${paymentIntentId}`,
        `An AI credit payment differs from its quote and was not applied. Store ${storeId}, payment ${paymentIntentId}: paid ${mismatch.paidPoisha} poisha, quoted ${mismatch.duePoisha} poisha. Settle it by hand.`,
      );
    }
  }

  private async grant(storeId: string, purchase: Purchase) {
    const quote = await this.repository.findQuote(storeId, purchase.quoteId);
    if (!quote) throw aiCreditsError('AI_TOP_UP_QUOTE_NOT_FOUND');
    await this.pool.grant(storeId, { purchaseId: purchase.id, credits: purchase.credits });
    const invoiceId = await this.invoices.issuePaidAiTopUpInvoice(storeId, {
      credits: purchase.credits,
      subtotalPoisha: quote.subtotalPoisha,
      vatPoisha: quote.vatPoisha,
      vatRateBasisPoints: quote.vatRateBasisPoints,
      paymentGateway: purchase.gateway,
    });
    await this.repository.markGranted(storeId, purchase.id, invoiceId, this.clock.now());
  }

  // For the staff refund screen: which of these payments bought AI credits, and why a refund is
  // blocked, if it is. Payments that are not top-ups are left out.
  async refundStatusByIntent(
    storeId: string,
    paymentIntentIds: string[],
  ): Promise<Map<string, { credits: number; blockedReason: AiTopUpRefundBlock | null }>> {
    const purchases = await this.repository.purchasesByIntent(storeId, paymentIntentIds);
    const status = new Map<string, { credits: number; blockedReason: AiTopUpRefundBlock | null }>();
    for (const purchase of purchases) {
      status.set(purchase.paymentIntentId, {
        credits: purchase.credits,
        blockedReason: await this.refundBlock(storeId, purchase),
      });
    }
    return status;
  }

  private async refundBlock(storeId: string, purchase: Purchase) {
    return aiTopUpRefundBlock({
      purchase,
      config: pricing.refund,
      isUsed: purchase.grantedAt ? await this.pool.isUsedSince(storeId, purchase.id) : false,
      now: this.clock.now(),
    });
  }

  // Called inside the transaction that reserves a staff refund. A payment that did not buy AI
  // credits is left alone. Under the purchase row lock and then the ledger lock, the same ones
  // settlement and spending take, it checks the refund rules and takes the credits back, so a
  // spend and a refund started together serialise and only one of them wins.
  async takeBackForRefund(
    storeId: string,
    input: { paymentIntentId: string; amountPoisha: number; refundKey: string },
  ): Promise<void> {
    const purchase = await this.repository.lockPurchaseByIntent(storeId, input.paymentIntentId);
    if (!purchase) return;
    const blocked = await this.refundBlock(storeId, purchase);
    if (blocked) throw aiTopUpRefundNotAllowed(blocked);
    if (input.amountPoisha !== purchase.totalPoisha)
      throw aiTopUpRefundNotAllowed('partial_amount');
    const reversed = await this.pool.reverseUnused(storeId, {
      purchaseId: purchase.id,
      credits: purchase.credits,
      idempotencyKey: `purchase:${purchase.id}:refund:${input.refundKey}:reversal`,
    });
    if (!reversed) throw aiTopUpRefundNotAllowed('credits_used');
    await this.repository.markRefunded(storeId, purchase.id, this.clock.now(), this.clock.now());
  }

  // The refund went through: issue the credit note for the same invoice the purchase was paid
  // with. A second call finds the note and does nothing.
  async completeRefund(storeId: string, paymentIntentId: string): Promise<void> {
    await this.transaction.run(storeId, async () => {
      const purchase = await this.repository.lockPurchaseByIntent(storeId, paymentIntentId);
      if (!purchase?.refundedAt || purchase.creditNoteId || !purchase.invoiceId) return;
      const creditNoteId = await this.invoices.issueCreditNote(storeId, purchase.invoiceId);
      await this.repository.saveCreditNote(storeId, purchase.id, creditNoteId, this.clock.now());
    });
  }

  // The gateway refused the refund, so the credits go back and the top-up can be refunded again.
  async releaseRefund(storeId: string, paymentIntentId: string, refundKey: string): Promise<void> {
    await this.transaction.run(storeId, async () => {
      const purchase = await this.repository.lockPurchaseByIntent(storeId, paymentIntentId);
      if (!purchase?.refundedAt || purchase.creditNoteId) return;
      await this.pool.restore(storeId, {
        purchaseId: purchase.id,
        credits: purchase.credits,
        idempotencyKey: `purchase:${purchase.id}:refund:${refundKey}:restore`,
      });
      await this.repository.markRefunded(storeId, purchase.id, null, this.clock.now());
    });
  }

  async purchase(storeId: string, id: string): Promise<AiCreditPurchase> {
    const purchase = await this.repository.findPurchase(storeId, id);
    if (!purchase) throw aiCreditsError('AI_TOP_UP_PURCHASE_NOT_FOUND');
    return this.toPurchase(storeId, purchase);
  }

  // Runs outside any transaction. A failed gateway call leaves the purchase unopened, and the
  // next call for the same quote tries again while the payment is still open.
  private async openPayment(storeId: string, purchase: Purchase): Promise<Purchase> {
    const status = await this.payments.billingIntentStatus(storeId, purchase.paymentIntentId);
    if (purchase.redirectUrl || status !== 'created') return purchase;
    const redirectUrl = await this.paymentStart.start(
      storeId,
      purchase.paymentIntentId,
      `${loadEnv().WEB_ORIGINS[0]}/billing/ai-credits/${purchase.id}`,
    );
    await this.repository.saveRedirectUrl(storeId, purchase.id, redirectUrl, this.clock.now());
    return { ...purchase, redirectUrl };
  }

  private async toPurchase(storeId: string, purchase: Purchase): Promise<AiCreditPurchase> {
    const quote = await this.repository.findQuote(storeId, purchase.quoteId);
    const intentStatus = await this.payments.billingIntentStatus(storeId, purchase.paymentIntentId);
    const status = purchase.grantedAt ? 'paid' : unpaidStatus(intentStatus);
    return {
      id: purchase.id,
      status,
      credits: purchase.credits,
      totalPoisha: purchase.totalPoisha,
      invoiceId: purchase.invoiceId,
      redirectUrl: status === 'pending' ? purchase.redirectUrl : null,
      expiresAt: quote!.expiresAt.toISOString(),
      createdAt: purchase.createdAt.toISOString(),
    };
  }
}

const endedStatuses: readonly string[] = ['failed', 'cancelled', 'expired', 'needs_review'];

// A succeeded payment stays pending until the settlement job grants the credits.
function unpaidStatus(intentStatus: string | undefined): AiCreditPurchase['status'] {
  return intentStatus && endedStatuses.includes(intentStatus)
    ? (intentStatus as AiCreditPurchase['status'])
    : 'pending';
}
