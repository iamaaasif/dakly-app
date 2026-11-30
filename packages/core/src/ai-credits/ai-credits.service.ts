import { randomUUID } from 'node:crypto';

import { Inject, Injectable } from '@nestjs/common';

import type {
  AiCreditPacksResponse,
  AiCreditPurchase,
  AiCreditQuote,
  AiCreditQuoteInput,
  StartAiCreditPurchaseInput,
} from '@dakly/contracts/ai-credits';
import { aiTopUpPricing } from '@dakly/contracts/pricing';

import { BillingPaymentStartService } from '../payments/billing-payment-start.service';
import { PaymentsService } from '../payments/payments.service';
import { Clock } from '../platform/clock';
import { loadEnv } from '../platform/config/env';
import { StoreTransaction } from '../platform/database/store-transaction';
import { MINUTE_MS } from '../platform/time';
import { priceTopUp } from './ai-credit-quote';
import { aiCreditsError } from './ai-credits.errors';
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
  ) {}

  listPacks(): AiCreditPacksResponse {
    return {
      packs: pricing.packs.map((pack) => ({ ...pack })),
      custom: { ...pricing.custom },
      vatRateBasisPoints: pricing.vatRateBasisPoints,
      gateways: [...pricing.enabledGateways],
    };
  }

  async quote(storeId: string, input: AiCreditQuoteInput): Promise<AiCreditQuote> {
    const price = priceTopUp(input, pricing);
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
    const enabled: readonly string[] = pricing.enabledGateways;
    if (!enabled.includes(input.gateway)) throw aiCreditsError('AI_TOP_UP_GATEWAY_UNAVAILABLE');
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
