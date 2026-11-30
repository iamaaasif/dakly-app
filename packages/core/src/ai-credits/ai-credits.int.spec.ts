import 'reflect-metadata';
import { randomUUID } from 'node:crypto';

import { and, eq, inArray } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { aiTopUpPricing } from '@dakly/contracts/pricing';
import { createDatabase } from '@dakly/db/client';
import { aiCreditPurchases, aiCreditQuotes } from '@dakly/db/schema/ai-credits';
import { paymentEvents, paymentIntents } from '@dakly/db/schema/payments';
import { outboxEvents } from '@dakly/db/schema/platform';
import { stores } from '@dakly/db/schema/stores';

import type { BillingPaymentStartService } from '../payments/billing-payment-start.service';
import type { PaymentsService } from '../payments/payments.service';
import { Clock } from '../platform/clock';
import { StoreTransaction } from '../platform/database/store-transaction';
import { TenantDatabase } from '../platform/database/tenant-database';
import { MINUTE_MS } from '../platform/time';
import { AiCreditsRepository } from './ai-credits.repository';
import { AiCreditsService } from './ai-credits.service';

const admin = createDatabase(process.env.DATABASE_ADMIN_URL!);
const app = createDatabase(process.env.DATABASE_URL!);
const database = new TenantDatabase(app.db);
const clock = new Clock();
let now = new Date('2026-11-30T03:00:00.000Z');
clock.now = () => now;
const transaction = new StoreTransaction(database);
let gatewayCalls = 0;
let gatewayFails = false;

// Stand-ins for the payments feature, which has its own tests. They write the same intent rows.
const payments = {
  async create(storeId: string, input: { amountPoisha: number; expiresAt: Date }) {
    const [intent] = await database.forStore(storeId, (tx) =>
      tx
        .insert(paymentIntents)
        .values({
          storeId,
          flow: 'billing',
          purpose: 'ai_top_up',
          gateway: 'nagad',
          amountPoisha: input.amountPoisha,
          merchantReference: `DK-${randomUUID()}`,
          expiresAt: input.expiresAt,
          nextCheckAt: input.expiresAt,
        })
        .returning({ id: paymentIntents.id }),
    );
    return intent!;
  },
  async billingIntentStatus(_storeId: string, intentId: string) {
    const [intent] = await admin.db
      .select({ status: paymentIntents.status })
      .from(paymentIntents)
      .where(eq(paymentIntents.id, intentId));
    return intent?.status;
  },
};
const paymentStart = {
  async start(_storeId: string, intentId: string) {
    gatewayCalls += 1;
    if (gatewayFails) throw new Error('Nagad is down');
    await admin.db
      .update(paymentIntents)
      .set({ status: 'pending' })
      .where(eq(paymentIntents.id, intentId));
    return 'https://nagad.test/pay';
  },
};
const credits = new AiCreditsService(
  new AiCreditsRepository(database),
  payments as unknown as PaymentsService,
  paymentStart as unknown as BillingPaymentStartService,
  transaction,
  clock,
);
const pack = aiTopUpPricing.packs[0];
let storeA = '';
let storeB = '';

beforeAll(async () => {
  const created = await admin.db
    .insert(stores)
    .values([{ name: 'AI credits A' }, { name: 'AI credits B' }])
    .returning({ id: stores.id });
  storeA = created[0]!.id;
  storeB = created[1]!.id;
});

afterAll(async () => {
  const ids = [storeA, storeB];
  await admin.db.delete(aiCreditPurchases).where(inArray(aiCreditPurchases.storeId, ids));
  await admin.db.delete(aiCreditQuotes).where(inArray(aiCreditQuotes.storeId, ids));
  await admin.db.delete(outboxEvents).where(inArray(outboxEvents.storeId, ids));
  await admin.db.delete(paymentEvents).where(inArray(paymentEvents.storeId, ids));
  await admin.db.delete(paymentIntents).where(inArray(paymentIntents.storeId, ids));
  await admin.db.delete(stores).where(inArray(stores.id, ids));
  await Promise.all([admin.pool.end(), app.pool.end()]);
});

describe('starting an AI credit purchase', () => {
  it('opens a payment for exactly the quoted price', async () => {
    const quote = await credits.quote(storeA, { packId: pack.id });
    expect(quote).toMatchObject({
      credits: pack.credits,
      subtotalPoisha: pack.pricePoisha,
      vatPoisha: 0,
      totalPoisha: pack.pricePoisha,
    });
    const purchase = await credits.startPurchase(storeA, {
      quoteId: quote.quoteId,
      gateway: 'nagad',
    });
    expect(purchase).toMatchObject({
      status: 'pending',
      credits: pack.credits,
      totalPoisha: pack.pricePoisha,
      redirectUrl: 'https://nagad.test/pay',
    });
    const [intent] = await admin.db
      .select()
      .from(paymentIntents)
      .where(
        eq(
          paymentIntents.id,
          (
            await admin.db
              .select({ id: aiCreditPurchases.paymentIntentId })
              .from(aiCreditPurchases)
              .where(eq(aiCreditPurchases.id, purchase.id))
          )[0]!.id,
        ),
      );
    expect(intent).toMatchObject({
      flow: 'billing',
      purpose: 'ai_top_up',
      status: 'pending',
      amountPoisha: pack.pricePoisha,
      storeId: storeA,
    });
    expect(intent!.expiresAt.getTime()).toBe(new Date(quote.expiresAt).getTime());
  });

  it('returns the same purchase when the same quote is submitted twice', async () => {
    const before = gatewayCalls;
    const quote = await credits.quote(storeA, { amountPoisha: 60_000 });
    const first = await credits.startPurchase(storeA, { quoteId: quote.quoteId, gateway: 'nagad' });
    const second = await credits.startPurchase(storeA, {
      quoteId: quote.quoteId,
      gateway: 'nagad',
    });
    expect(second.id).toBe(first.id);
    expect(second.redirectUrl).toBe(first.redirectUrl);
    expect(gatewayCalls - before).toBe(1);
    const rows = await admin.db
      .select()
      .from(aiCreditPurchases)
      .where(
        and(eq(aiCreditPurchases.storeId, storeA), eq(aiCreditPurchases.quoteId, quote.quoteId)),
      );
    expect(rows).toHaveLength(1);
  });

  it('retries the gateway when the first call failed', async () => {
    const quote = await credits.quote(storeA, { packId: pack.id });
    gatewayFails = true;
    await expect(
      credits.startPurchase(storeA, { quoteId: quote.quoteId, gateway: 'nagad' }),
    ).rejects.toThrow('Nagad is down');
    gatewayFails = false;
    const purchase = await credits.startPurchase(storeA, {
      quoteId: quote.quoteId,
      gateway: 'nagad',
    });
    expect(purchase).toMatchObject({ status: 'pending', redirectUrl: 'https://nagad.test/pay' });
  });

  it('refuses a gateway that is not enabled', async () => {
    const quote = await credits.quote(storeA, { packId: pack.id });
    await expect(
      credits.startPurchase(storeA, { quoteId: quote.quoteId, gateway: 'bkash' }),
    ).rejects.toMatchObject({ code: 'AI_TOP_UP_GATEWAY_UNAVAILABLE' });
  });

  it('refuses an expired quote', async () => {
    const quote = await credits.quote(storeA, { packId: pack.id });
    now = new Date(now.getTime() + (aiTopUpPricing.quoteValidMinutes + 1) * MINUTE_MS);
    await expect(
      credits.startPurchase(storeA, { quoteId: quote.quoteId, gateway: 'nagad' }),
    ).rejects.toMatchObject({ code: 'AI_TOP_UP_QUOTE_EXPIRED' });
    now = new Date('2026-11-30T03:00:00.000Z');
  });

  it('keeps one store from using or reading another store purchase', async () => {
    const quote = await credits.quote(storeA, { packId: pack.id });
    await expect(
      credits.startPurchase(storeB, { quoteId: quote.quoteId, gateway: 'nagad' }),
    ).rejects.toMatchObject({ code: 'AI_TOP_UP_QUOTE_NOT_FOUND' });
    const purchase = await credits.startPurchase(storeA, {
      quoteId: quote.quoteId,
      gateway: 'nagad',
    });
    await expect(credits.purchase(storeB, purchase.id)).rejects.toMatchObject({
      code: 'AI_TOP_UP_PURCHASE_NOT_FOUND',
    });
  });

  it('reports a payment held for review as needs_review, never paid', async () => {
    const quote = await credits.quote(storeA, { packId: pack.id });
    const purchase = await credits.startPurchase(storeA, {
      quoteId: quote.quoteId,
      gateway: 'nagad',
    });
    const [row] = await admin.db
      .select({ intentId: aiCreditPurchases.paymentIntentId })
      .from(aiCreditPurchases)
      .where(eq(aiCreditPurchases.id, purchase.id));
    await admin.db
      .update(paymentIntents)
      .set({ status: 'needs_review', reviewReason: 'late_success' })
      .where(eq(paymentIntents.id, row!.intentId));
    expect(await credits.purchase(storeA, purchase.id)).toMatchObject({
      status: 'needs_review',
      redirectUrl: null,
    });
  });
});
