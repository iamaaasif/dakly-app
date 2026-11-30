import { Inject, Injectable } from '@nestjs/common';
import { and, eq, inArray } from 'drizzle-orm';

import { aiCreditPurchases, aiCreditQuotes } from '@dakly/db/schema/ai-credits';

import { TenantDatabase } from '../platform/database/tenant-database';

type QuoteInsert = Omit<typeof aiCreditQuotes.$inferInsert, 'storeId'>;
type PurchaseInsert = Omit<typeof aiCreditPurchases.$inferInsert, 'storeId'>;

@Injectable()
export class AiCreditsRepository {
  constructor(@Inject(TenantDatabase) private readonly database: TenantDatabase) {}

  async insertQuote(storeId: string, values: QuoteInsert) {
    const [quote] = await this.database.forStore(storeId, (tx) =>
      tx
        .insert(aiCreditQuotes)
        .values({ ...values, storeId })
        .returning(),
    );
    return quote!;
  }

  async findQuote(storeId: string, id: string) {
    const [quote] = await this.database.forStore(storeId, (tx) =>
      tx
        .select()
        .from(aiCreditQuotes)
        .where(and(eq(aiCreditQuotes.storeId, storeId), eq(aiCreditQuotes.id, id))),
    );
    return quote;
  }

  async insertPurchase(storeId: string, values: PurchaseInsert) {
    const [purchase] = await this.database.forStore(storeId, (tx) =>
      tx
        .insert(aiCreditPurchases)
        .values({ ...values, storeId })
        .returning(),
    );
    return purchase!;
  }

  async findPurchase(storeId: string, id: string) {
    const [purchase] = await this.database.forStore(storeId, (tx) =>
      tx
        .select()
        .from(aiCreditPurchases)
        .where(and(eq(aiCreditPurchases.storeId, storeId), eq(aiCreditPurchases.id, id))),
    );
    return purchase;
  }

  async findPurchaseByQuote(storeId: string, quoteId: string) {
    const [purchase] = await this.database.forStore(storeId, (tx) =>
      tx
        .select()
        .from(aiCreditPurchases)
        .where(and(eq(aiCreditPurchases.storeId, storeId), eq(aiCreditPurchases.quoteId, quoteId))),
    );
    return purchase;
  }

  async saveRedirectUrl(storeId: string, id: string, redirectUrl: string, now: Date) {
    await this.database.forStore(storeId, (tx) =>
      tx
        .update(aiCreditPurchases)
        .set({ redirectUrl, updatedAt: now })
        .where(and(eq(aiCreditPurchases.storeId, storeId), eq(aiCreditPurchases.id, id))),
    );
  }

  async lockPurchaseByIntent(storeId: string, paymentIntentId: string) {
    const [purchase] = await this.database.forStore(storeId, (tx) =>
      tx
        .select()
        .from(aiCreditPurchases)
        .where(
          and(
            eq(aiCreditPurchases.storeId, storeId),
            eq(aiCreditPurchases.paymentIntentId, paymentIntentId),
          ),
        )
        .for('no key update'),
    );
    return purchase;
  }

  async purchasesByIntent(storeId: string, paymentIntentIds: string[]) {
    if (paymentIntentIds.length === 0) return [];
    return this.database.forStore(storeId, (tx) =>
      tx
        .select()
        .from(aiCreditPurchases)
        .where(
          and(
            eq(aiCreditPurchases.storeId, storeId),
            inArray(aiCreditPurchases.paymentIntentId, paymentIntentIds),
          ),
        ),
    );
  }

  async markRefunded(storeId: string, id: string, refundedAt: Date | null, now: Date) {
    await this.database.forStore(storeId, (tx) =>
      tx
        .update(aiCreditPurchases)
        .set({ refundedAt, updatedAt: now })
        .where(and(eq(aiCreditPurchases.storeId, storeId), eq(aiCreditPurchases.id, id))),
    );
  }

  async saveCreditNote(storeId: string, id: string, creditNoteId: string, now: Date) {
    await this.database.forStore(storeId, (tx) =>
      tx
        .update(aiCreditPurchases)
        .set({ creditNoteId, updatedAt: now })
        .where(and(eq(aiCreditPurchases.storeId, storeId), eq(aiCreditPurchases.id, id))),
    );
  }

  async markGranted(storeId: string, id: string, invoiceId: string, now: Date) {
    await this.database.forStore(storeId, (tx) =>
      tx
        .update(aiCreditPurchases)
        .set({ invoiceId, grantedAt: now, updatedAt: now })
        .where(and(eq(aiCreditPurchases.storeId, storeId), eq(aiCreditPurchases.id, id))),
    );
  }
}
