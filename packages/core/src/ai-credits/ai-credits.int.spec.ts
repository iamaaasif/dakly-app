import 'reflect-metadata';
import { randomUUID } from 'node:crypto';

import { Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { and, eq, inArray } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { aiTopUpPricing } from '@dakly/contracts/pricing';
import { createDatabase } from '@dakly/db/client';
import { aiCreditLedger, aiCreditPurchases, aiCreditQuotes } from '@dakly/db/schema/ai-credits';
import { invoices } from '@dakly/db/schema/billing';
import { paymentEvents, paymentIntents } from '@dakly/db/schema/payments';
import { outboxEvents } from '@dakly/db/schema/platform';
import { stores } from '@dakly/db/schema/stores';

import { StaffAlertsService } from '../admin/staff-alerts.service';
import { InvoicesModule } from '../invoices/invoices.module';
import { BillingPaymentStartService } from '../payments/billing-payment-start.service';
import { PaymentsService } from '../payments/payments.service';
import { Clock } from '../platform/clock';
import { DatabaseModule } from '../platform/database/database.module';
import { TenantDatabase } from '../platform/database/tenant-database';
import { MINUTE_MS } from '../platform/time';
import { AiCreditLedgerRepository } from './ai-credit-ledger.repository';
import { AiCreditPackPricesRepository } from './ai-credit-pack-prices.repository';
import { AiCreditPoolService } from './ai-credit-pool.service';
import { AiCreditsRepository } from './ai-credits.repository';
import { AiCreditsService } from './ai-credits.service';

const admin = createDatabase(process.env.DATABASE_ADMIN_URL!);
const clock = new Clock();
let now = new Date('2026-11-30T03:00:00.000Z');
clock.now = () => now;
let gatewayCalls = 0;
let gatewayFails = false;
const alerts: string[] = [];
let database: TenantDatabase;
let credits: AiCreditsService;
let close: () => Promise<void>;

// Stand-ins for the payments feature, which has its own tests. They read and write the same
// intent rows; invoices and the ledger are the real ones.
const payments = {
  requireAvailableGateway: PaymentsService.prototype.requireAvailableGateway,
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
    return (await intentRow(intentId))?.status;
  },
  async succeededAiTopUpPayment(_storeId: string, intentId: string) {
    const intent = await intentRow(intentId);
    return intent?.status === 'succeeded'
      ? { amountPoisha: intent.amountPoisha, currency: intent.currency }
      : undefined;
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

async function intentRow(intentId: string) {
  const [intent] = await admin.db
    .select()
    .from(paymentIntents)
    .where(eq(paymentIntents.id, intentId));
  return intent;
}

class TestModule {}
Module({
  imports: [DatabaseModule, InvoicesModule],
  providers: [
    AiCreditLedgerRepository,
    AiCreditPackPricesRepository,
    AiCreditPoolService,
    AiCreditsRepository,
    AiCreditsService,
    { provide: Clock, useValue: clock },
    { provide: PaymentsService, useValue: payments },
    { provide: BillingPaymentStartService, useValue: paymentStart },
    {
      provide: StaffAlertsService,
      useValue: {
        notify: async (_id: string, text: string) => {
          alerts.push(text);
          return true;
        },
      },
    },
  ],
})(TestModule);

const pack = aiTopUpPricing.packs[0];
let storeA = '';
let storeB = '';

beforeAll(async () => {
  const module = await NestFactory.createApplicationContext(TestModule, { logger: false });
  credits = module.get(AiCreditsService);
  database = module.get(TenantDatabase);
  close = () => module.close();
  const created = await admin.db
    .insert(stores)
    .values([{ name: 'AI credits A' }, { name: 'AI credits B' }])
    .returning({ id: stores.id });
  storeA = created[0]!.id;
  storeB = created[1]!.id;
});

afterAll(async () => {
  const ids = [storeA, storeB];
  await admin.db.delete(aiCreditLedger).where(inArray(aiCreditLedger.storeId, ids));
  await admin.db.delete(aiCreditPurchases).where(inArray(aiCreditPurchases.storeId, ids));
  await admin.db.delete(invoices).where(inArray(invoices.storeId, ids));
  await admin.db.delete(aiCreditQuotes).where(inArray(aiCreditQuotes.storeId, ids));
  await admin.db.delete(outboxEvents).where(inArray(outboxEvents.storeId, ids));
  await admin.db.delete(paymentEvents).where(inArray(paymentEvents.storeId, ids));
  await admin.db.delete(paymentIntents).where(inArray(paymentIntents.storeId, ids));
  await admin.db.delete(stores).where(inArray(stores.id, ids));
  await close();
  await admin.pool.end();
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
    ).rejects.toMatchObject({ code: 'PAYMENT_GATEWAY_COMING_SOON' });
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

async function paidPurchase(storeId: string, input: { packId: string } | { amountPoisha: number }) {
  const quote = await credits.quote(storeId, input);
  const purchase = await credits.startPurchase(storeId, {
    quoteId: quote.quoteId,
    gateway: 'nagad',
  });
  const [row] = await admin.db
    .select({ intentId: aiCreditPurchases.paymentIntentId })
    .from(aiCreditPurchases)
    .where(eq(aiCreditPurchases.id, purchase.id));
  return { purchase, quote, intentId: row!.intentId };
}

function confirmPayment(intentId: string, amountPoisha?: number) {
  return admin.db
    .update(paymentIntents)
    .set({ status: 'succeeded', ...(amountPoisha ? { amountPoisha } : {}) })
    .where(eq(paymentIntents.id, intentId));
}

describe('settling a verified AI credit payment', () => {
  it('grants the credits once and issues one receipt', async () => {
    const before = await credits.balance(storeA);
    const { purchase, intentId } = await paidPurchase(storeA, { packId: pack.id });
    await confirmPayment(intentId);
    await credits.settle(storeA, intentId);
    const paid = await credits.purchase(storeA, purchase.id);
    expect(paid).toMatchObject({ status: 'paid', redirectUrl: null });
    expect(paid.invoiceId).not.toBeNull();
    expect(await credits.balance(storeA)).toBe(before + pack.credits);
    const [invoice] = await admin.db
      .select()
      .from(invoices)
      .where(eq(invoices.id, paid.invoiceId!));
    expect(invoice).toMatchObject({
      status: 'paid',
      purchaseKind: 'ai_top_up',
      subtotalPoisha: pack.pricePoisha,
      vatPoisha: 0,
      totalPoisha: pack.pricePoisha,
      storeId: storeA,
    });
  });

  it('snapshots the billing name, address and BIN when issuing a receipt', async () => {
    const billTo = {
      name: 'Dhaka Threads Limited',
      email: 'accounts@dhakathreads.example.test',
      address: 'Dhanmondi, Dhaka',
      vatBin: '1234567890123',
    };
    await admin.db
      .update(stores)
      .set({
        legalName: billTo.name,
        email: billTo.email,
        address: billTo.address,
        vatBin: billTo.vatBin,
      })
      .where(eq(stores.id, storeA));
    try {
      const { purchase, intentId } = await paidPurchase(storeA, { packId: pack.id });
      await confirmPayment(intentId);
      await credits.settle(storeA, intentId);
      const paid = await credits.purchase(storeA, purchase.id);
      await admin.db.update(stores).set({ legalName: 'New name' }).where(eq(stores.id, storeA));
      const [invoice] = await admin.db
        .select({ billTo: invoices.billTo })
        .from(invoices)
        .where(eq(invoices.id, paid.invoiceId!));
      expect(invoice?.billTo).toMatchObject(billTo);
    } finally {
      await admin.db
        .update(stores)
        .set({ legalName: null, email: null, address: null, vatBin: null })
        .where(eq(stores.id, storeA));
    }
  });

  it('does nothing when the same payment is settled again or at the same time', async () => {
    const before = await credits.balance(storeA);
    const { purchase, intentId } = await paidPurchase(storeA, { amountPoisha: 60_000 });
    await confirmPayment(intentId);
    await Promise.all([credits.settle(storeA, intentId), credits.settle(storeA, intentId)]);
    await credits.settle(storeA, intentId);
    expect(await credits.balance(storeA)).toBe(before + 1_500);
    const receipts = await admin.db
      .select({ id: invoices.id })
      .from(invoices)
      .where(eq(invoices.id, (await credits.purchase(storeA, purchase.id)).invoiceId!));
    expect(receipts).toHaveLength(1);
    const grants = await admin.db
      .select({ id: aiCreditLedger.id })
      .from(aiCreditLedger)
      .where(eq(aiCreditLedger.purchaseId, purchase.id));
    expect(grants).toHaveLength(1);
  });

  it('grants nothing while the payment is only redirected, not confirmed', async () => {
    const before = await credits.balance(storeA);
    const { purchase, intentId } = await paidPurchase(storeA, { packId: pack.id });
    await credits.settle(storeA, intentId);
    expect(await credits.purchase(storeA, purchase.id)).toMatchObject({ status: 'pending' });
    expect(await credits.balance(storeA)).toBe(before);
  });

  it('grants nothing when the payment is held for review', async () => {
    const before = await credits.balance(storeA);
    const { purchase, intentId } = await paidPurchase(storeA, { packId: pack.id });
    await admin.db
      .update(paymentIntents)
      .set({ status: 'needs_review', reviewReason: 'late_success' })
      .where(eq(paymentIntents.id, intentId));
    await credits.settle(storeA, intentId);
    expect(await credits.purchase(storeA, purchase.id)).toMatchObject({ status: 'needs_review' });
    expect(await credits.balance(storeA)).toBe(before);
  });

  it('grants nothing and alerts staff when the paid amount differs from the quote', async () => {
    const before = await credits.balance(storeA);
    const { purchase, intentId } = await paidPurchase(storeA, { packId: pack.id });
    await confirmPayment(intentId, pack.pricePoisha - 1);
    await credits.settle(storeA, intentId);
    expect((await credits.purchase(storeA, purchase.id)).status).toBe('pending');
    expect(await credits.balance(storeA)).toBe(before);
    expect(alerts.at(-1)).toContain(intentId);
  });

  it('ignores a payment that is not an AI top-up', async () => {
    await expect(credits.settle(storeA, randomUUID())).resolves.toBeUndefined();
  });

  it('keeps each store ledger and receipts to itself', async () => {
    const beforeB = await credits.balance(storeB);
    const { intentId } = await paidPurchase(storeA, { packId: pack.id });
    await confirmPayment(intentId);
    await credits.settle(storeB, intentId);
    expect(await credits.balance(storeB)).toBe(beforeB);
    await credits.settle(storeA, intentId);
    expect(await credits.balance(storeB)).toBe(beforeB);
    const rows = await database.forStore(storeB, (tx) => tx.select().from(aiCreditLedger));
    expect(rows.every((row) => row.storeId === storeB)).toBe(true);
  });

  it('numbers receipts without gaps after a failed settlement', async () => {
    const { intentId } = await paidPurchase(storeA, { packId: pack.id });
    await confirmPayment(intentId);
    const numberOf = async () => {
      const rows = await admin.db
        .select({ number: invoices.number })
        .from(invoices)
        .where(eq(invoices.storeId, storeA));
      return rows.map((row) => Number(row.number.split('-').at(-1))).sort((a, b) => a - b);
    };
    const before = await numberOf();
    await credits.settle(storeA, intentId);
    const after = await numberOf();
    expect(after).toHaveLength(before.length + 1);
    expect(after.at(-1)).toBe(after[0]! + after.length - 1);
  });
});
