import 'reflect-metadata';
import { createHash, createHmac, createSecretKey, randomUUID, timingSafeEqual } from 'node:crypto';

import { Global, Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import type { Queue } from 'bullmq';
import { and, eq, inArray, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createDatabase } from '@dakly/db/client';
import { invoices } from '@dakly/db/schema/billing';
import {
  gatewaySettlementLines,
  paymentEvents,
  paymentGatewayCredentials,
  paymentIntents,
  refunds,
} from '@dakly/db/schema/payments';
import { outboxEvents, webhookEvents } from '@dakly/db/schema/platform';
import { stores } from '@dakly/db/schema/stores';
import type { PaymentDriver, PaymentStatus } from '@dakly/providers/payment/payment-driver';

import { InvoicesModule } from '../invoices/invoices.module';
import { InvoicesService } from '../invoices/invoices.service';
import type { NotificationsService } from '../notifications/notifications.service';
import type { RateLimiter } from '../platform/cache/rate-limiter';
import { Clock } from '../platform/clock';
import { EnvelopeEncryption } from '../platform/crypto/envelope-encryption';
import { StoreTransaction } from '../platform/database/store-transaction';
import { TenantDatabase } from '../platform/database/tenant-database';
import { AppErrorFilter } from '../platform/errors/app-error.filter';
import { OutboxRepository } from '../platform/outbox/outbox.repository';
import { OutboxService } from '../platform/outbox/outbox.service';
import type { StoresService } from '../stores/stores.service';
import { VerifyPaymentJob } from './jobs/verify-payment.job';
import { PaymentCallbackVerificationService } from './payment-callback-verification.service';
import { PaymentCallbacksController } from './payment-callbacks.controller';
import { PaymentCallbacksRepository } from './payment-callbacks.repository';
import { PaymentCallbacksService } from './payment-callbacks.service';
import { PaymentGatewayService } from './payment-gateway.service';
import { PaymentJobsService } from './payment-jobs.service';
import { PaymentSettlementsRepository } from './payment-settlements.repository';
import { PaymentsRepository } from './payments.repository';
import { PaymentsService } from './payments.service';
import { RefundsRepository } from './refunds.repository';
import { RefundsService } from './refunds.service';

const admin = createDatabase(process.env.DATABASE_ADMIN_URL!);
const app = createDatabase(process.env.DATABASE_URL!);
const database = new TenantDatabase(app.db);
const clock = new Clock();
const now = new Date('2026-11-19T03:00:00.000Z');
clock.now = () => now;
const repository = new PaymentsRepository(database);
const transaction = new StoreTransaction(database);
const outbox = new OutboxService(new OutboxRepository(app.db, database), transaction);
const payments = new PaymentsService(repository, transaction, clock, outbox, {
  notify: async () => {},
} as NotificationsService);
const signingKey = 'test-payment-callback-signing-key';
const driver: PaymentDriver = {
  gateway: 'bkash',
  callbackHeaders: ['x-test-signature'],
  callbackReference(rawBody) {
    return JSON.parse(rawBody.toString()) as string;
  },
  async createPayment(input) {
    return { gatewayPaymentId: input.orderReference, redirectUrl: 'https://checkout.example' };
  },
  async getStatus(gatewayPaymentId) {
    return paid(gatewayPaymentId);
  },
  async refund() {
    return { status: 'unsupported' };
  },
  verifyCallback(rawBody, headers, merchant) {
    const key = merchant.flow === 'shop' ? merchant.credentials : signingKey;
    const digest = createHmac('sha256', key).update(rawBody).digest();
    const header = headers['x-test-signature'];
    if (typeof header !== 'string') return;
    const signature = Buffer.from(header, 'hex');
    if (signature.length !== digest.length || !timingSafeEqual(signature, digest)) return;
    const merchantReference = JSON.parse(rawBody.toString()) as string;
    return { eventId: 'callback-' + merchantReference, merchantReference };
  },
};
const callbackRepository = new PaymentCallbacksRepository(app.db);
const jobs: { webhookEventId: string }[] = [];
const encryption = new EnvelopeEncryption({
  currentKeyVersion: 1,
  masterKeys: new Map([[1, createSecretKey(Buffer.alloc(32, 1))]]),
});
const callbacks = new PaymentCallbacksService(
  callbackRepository,
  clock,
  [driver],
  { consume: async () => ({ allowed: true, retryAfter: 0 }) } as RateLimiter,
  { add: async (_name: string, job: (typeof jobs)[number]) => jobs.push(job) } as Queue,
);
const verifier = new PaymentCallbackVerificationService(
  callbackRepository,
  repository,
  payments,
  clock,
  encryption,
  [driver],
);
const gateway = new PaymentGatewayService(payments, repository, clock, encryption, [driver]);
const verify = new VerifyPaymentJob(gateway);
const externalIds = new Set<string>();
class PaymentTestDatabaseModule {}
Global()(PaymentTestDatabaseModule);
Module({
  providers: [{ provide: TenantDatabase, useValue: database }],
  exports: [TenantDatabase],
})(PaymentTestDatabaseModule);

class PaymentTestModule {}
Module({
  imports: [PaymentTestDatabaseModule, InvoicesModule],
  controllers: [PaymentCallbacksController],
  providers: [{ provide: PaymentCallbacksService, useValue: callbacks }],
})(PaymentTestModule);
let http: NestFastifyApplication;

let storeA: string;
let storeB: string;

beforeAll(async () => {
  http = await NestFactory.create<NestFastifyApplication>(PaymentTestModule, new FastifyAdapter(), {
    rawBody: true,
    logger: false,
  });
  http.useGlobalFilters(new AppErrorFilter());
  await http.init();
  const created = await admin.db
    .insert(stores)
    .values([{ name: 'Payments A' }, { name: 'Payments B' }])
    .returning({ id: stores.id });
  storeA = created[0]!.id;
  storeB = created[1]!.id;
});

afterAll(async () => {
  await http?.close();
  await admin.db.delete(webhookEvents).where(inArray(webhookEvents.externalId, [...externalIds]));
  if (storeA && storeB) {
    await admin.db.delete(gatewaySettlementLines).where(
      inArray(
        gatewaySettlementLines.gatewayTransactionId,
        admin.db
          .select({ id: paymentIntents.merchantReference })
          .from(paymentIntents)
          .where(inArray(paymentIntents.storeId, [storeA, storeB])),
      ),
    );
    await admin.db.delete(outboxEvents).where(inArray(outboxEvents.storeId, [storeA, storeB]));
    await admin.db.delete(paymentEvents).where(inArray(paymentEvents.storeId, [storeA, storeB]));
    await admin.db.delete(refunds).where(inArray(refunds.storeId, [storeA, storeB]));
    await admin.db.delete(paymentIntents).where(inArray(paymentIntents.storeId, [storeA, storeB]));
    await admin.db
      .delete(paymentGatewayCredentials)
      .where(inArray(paymentGatewayCredentials.storeId, [storeA, storeB]));
    await admin.db.delete(invoices).where(inArray(invoices.storeId, [storeA, storeB]));
    await admin.db.delete(stores).where(inArray(stores.id, [storeA, storeB]));
  }
  await Promise.all([admin.pool.end(), app.pool.end()]);
});

function createIntent() {
  return payments.create(storeA, {
    flow: 'billing',
    gateway: 'bkash',
    purpose: 'subscription',
    amountPoisha: 12000,
    expiresAt: new Date('2026-11-19T04:00:00.000Z'),
  });
}

async function pendingIntent() {
  const intent = await createIntent();
  await payments.redirected(storeA, intent.id, intent.merchantReference);
  return intent;
}

async function applyCurrent(storeId: string, intentId: string, result: PaymentStatus) {
  const intent = await repository.find(storeId, intentId);
  await payments.applyStatus(storeId, intentId, result, intent?.nextCheckAt ?? now);
}

function paid(merchantReference: string, amountPoisha = 12000) {
  return {
    status: 'paid',
    merchantReference,
    amountPoisha,
    currency: 'BDT',
    transactionId: merchantReference,
  } as const;
}

async function deliver(payload: string, key = signingKey, signed = payload) {
  const headers = signatureHeaders(key, signed);
  externalIds.add(receiptId(payload, headers));
  return http.inject({
    method: 'POST',
    url: '/webhooks/payments/bkash',
    headers: {
      'content-type': 'application/json',
      ...headers,
    },
    payload,
  });
}

function signatureHeaders(key: string, signed: string) {
  return { 'x-test-signature': createHmac('sha256', key).update(signed).digest('hex') };
}

function receiptId(payload: string, headers: ReturnType<typeof signatureHeaders>) {
  return createHash('sha256').update(payload).update(JSON.stringify(headers)).digest('hex');
}

async function receipt(payload: string, key = signingKey, signed = payload) {
  const [row] = await admin.db
    .select()
    .from(webhookEvents)
    .where(
      and(
        eq(webhookEvents.provider, 'bkash'),
        eq(webhookEvents.externalId, receiptId(payload, signatureHeaders(key, signed))),
      ),
    );
  return row;
}

async function processReceipt(payload: string, key = signingKey, signed = payload) {
  const id = (await receipt(payload, key, signed))!.id;
  const job = jobs.find((candidate) => candidate.webhookEventId === id)!;
  await verifier.process(job.webhookEventId, false);
}

async function shopCredential(
  storeId: string,
  key: string,
  mode: 'live' | 'sandbox' = 'live',
  gateway: 'bkash' | 'nagad' = 'bkash',
) {
  const protectedKey = encryption.encrypt(
    { owner: 'store', storeId, purpose: 'payment-gateway-credentials' },
    Buffer.from(key),
  );
  const [row] = await admin.db
    .insert(paymentGatewayCredentials)
    .values({
      ...protectedKey,
      storeId,
      gateway,
      mode,
      accountLabel: 'Shop merchant',
    })
    .returning({ id: paymentGatewayCredentials.id });
  return row!.id;
}

describe('Payment intents (Postgres)', () => {
  it('keeps a pending Nagad subscription redirect scoped to its store and expiry', async () => {
    const expiresAt = new Date(now.getTime() + 60_000);
    const subscriptionTerms = {
      planId: 'starter',
      billingCycle: 'monthly',
      periodEnd: now.toISOString(),
    } as const;
    const intent = await payments.create(
      storeB,
      {
        flow: 'billing',
        purpose: 'subscription',
        gateway: 'nagad',
        amountPoisha: 12000,
        expiresAt,
      },
      undefined,
      subscriptionTerms,
    );
    const redirectUrl = 'https://checkout.example/subscription';
    await payments.redirected(storeB, intent.id, 'subscription-gateway-id', redirectUrl);

    await expect(payments.subscriptionCheckout(storeB, now)).resolves.toMatchObject({
      id: intent.id,
      status: 'pending',
      redirectUrl,
      subscriptionTerms,
    });
    await expect(payments.subscriptionCheckout(storeB, now, now)).resolves.toBeUndefined();
    await expect(payments.subscriptionCheckout(storeA, now)).resolves.toBeUndefined();
    await expect(payments.subscriptionCheckout(storeB, expiresAt)).resolves.toBeUndefined();
  });

  it('keeps a paid stale upgrade in review and releases its subscription checkout', async () => {
    const expiresAt = new Date(now.getTime() + 60_000);
    const intent = await payments.create(
      storeA,
      {
        flow: 'billing',
        purpose: 'subscription',
        gateway: 'nagad',
        amountPoisha: 12000,
        expiresAt,
      },
      undefined,
      {
        planId: 'growth',
        billingCycle: 'monthly',
        periodEnd: expiresAt.toISOString(),
        upgrade: { fromPlanId: 'starter', pricePoisha: 149_000, subtotalPoisha: 10_435 },
      },
    );
    await payments.redirected(storeA, intent.id, 'stale-upgrade');
    await payments.applyStatus(storeA, intent.id, paid(intent.merchantReference), now);
    await expect(payments.succeededSubscriptionPayment(storeA, intent.id)).resolves.toMatchObject({
      succeededAt: now,
    });
    await expect(payments.subscriptionCheckout(storeA, now)).resolves.toMatchObject({
      id: intent.id,
    });

    await expect(
      payments.flagSubscriptionUpgradeForReview(storeB, intent.id),
    ).rejects.toMatchObject({ code: 'PAYMENT_INTENT_NOT_FOUND' });
    await expect(payments.subscriptionCheckout(storeA, now)).resolves.toMatchObject({
      id: intent.id,
    });
    await payments.flagSubscriptionUpgradeForReview(storeA, intent.id);
    await payments.flagSubscriptionUpgradeForReview(storeA, intent.id);
    await expect(repository.find(storeA, intent.id)).resolves.toMatchObject({
      status: 'needs_review',
      succeededAt: now,
    });
    await expect(payments.subscriptionCheckout(storeA, expiresAt)).resolves.toBeUndefined();
  });

  it('writes one callback event when the same delivery races itself', async () => {
    const intent = await pendingIntent();
    const original = JSON.stringify(intent.merchantReference);
    const tampered = original + ' ';
    expect((await deliver(tampered, signingKey, original)).statusCode).toBe(204);
    await processReceipt(tampered, signingKey, original);
    expect(await receipt(tampered, signingKey, original)).toMatchObject({
      status: 'ignored',
      payload: null,
    });
    const deliveries = await Promise.all([deliver(original), deliver(original)]);
    expect(deliveries.map(({ statusCode }) => statusCode)).toEqual([204, 204]);
    const valid = (await receipt(original))!.id;
    expect(jobs.filter((job) => job.webhookEventId === valid)).toHaveLength(1);
    await Promise.all([processReceipt(original), processReceipt(original)]);
    const rows = await admin.db
      .select()
      .from(paymentEvents)
      .where(and(eq(paymentEvents.paymentIntentId, intent.id), eq(paymentEvents.kind, 'callback')));
    expect(rows).toHaveLength(1);
    expect(await repository.find(storeA, intent.id)).toMatchObject({ status: 'pending' });
    await applyCurrent(storeA, intent.id, paid(intent.merchantReference));
    await applyCurrent(storeA, intent.id, paid(intent.merchantReference));
    expect(await repository.find(storeA, intent.id)).toMatchObject({ status: 'succeeded' });
    const changes = await admin.db
      .select()
      .from(paymentEvents)
      .where(
        and(eq(paymentEvents.paymentIntentId, intent.id), eq(paymentEvents.toStatus, 'succeeded')),
      );
    expect(changes).toHaveLength(1);
    const published = await admin.db
      .select({ type: outboxEvents.type })
      .from(outboxEvents)
      .where(
        and(
          eq(outboxEvents.storeId, storeA),
          sql`${outboxEvents.payload}->>'paymentIntentId' = ${intent.id}`,
        ),
      );
    expect(published.map(({ type }) => type).sort()).toEqual([
      'payment.succeeded',
      'payment.verification_requested',
    ]);
  });

  it('keeps a valid shop delivery when a forged callback has the same body', async () => {
    const ownKey = 'shop-a-callback-key';
    const otherKey = 'shop-b-callback-key';
    const credentialId = await shopCredential(storeA, ownKey);
    await shopCredential(storeB, otherKey);
    const intent = await payments.create(storeA, {
      flow: 'shop',
      gateway: 'bkash',
      purpose: 'order_advance',
      credentialId,
      amountPoisha: 12000,
      expiresAt: new Date('2026-11-19T04:00:00.000Z'),
    });
    await payments.redirected(storeA, intent.id, intent.merchantReference);
    const payload = JSON.stringify(intent.merchantReference);
    const callbackRows = () =>
      admin.db
        .select()
        .from(paymentEvents)
        .where(
          and(eq(paymentEvents.paymentIntentId, intent.id), eq(paymentEvents.kind, 'callback')),
        );
    expect((await deliver(payload, ownKey)).statusCode).toBe(204);
    expect((await deliver(payload, otherKey)).statusCode).toBe(204);
    expect((await receipt(payload, ownKey))!.id).not.toBe((await receipt(payload, otherKey))!.id);
    await processReceipt(payload, otherKey);
    expect(await receipt(payload, otherKey)).toMatchObject({ status: 'ignored', payload: null });
    expect(await callbackRows()).toEqual([]);
    await processReceipt(payload, ownKey);
    expect(await receipt(payload, ownKey)).toMatchObject({ status: 'processed', payload: null });
    expect(await callbackRows()).toHaveLength(1);
    expect(await repository.find(storeA, intent.id)).toMatchObject({
      status: 'pending',
      nextCheckAt: now,
    });
  });

  it('rejects an oversized callback before storing it', async () => {
    const payload = JSON.stringify('x'.repeat(64 * 1024));
    expect((await deliver(payload)).statusCode).toBe(413);
    expect(await receipt(payload)).toBeUndefined();
  });

  it('refuses a verified payment with a different amount', async () => {
    const intent = await pendingIntent();
    await applyCurrent(storeA, intent.id, paid(intent.merchantReference, 13000));
    expect(await repository.find(storeA, intent.id)).toMatchObject({
      status: 'needs_review',
      reviewReason: 'amount_mismatch',
      succeededAt: null,
    });
  });

  it('does not succeed an expired intent', async () => {
    const intent = await pendingIntent();
    await admin.db
      .update(paymentIntents)
      .set({ expiresAt: now })
      .where(eq(paymentIntents.id, intent.id));
    await payments.expire(storeA, intent.id);
    await applyCurrent(storeA, intent.id, paid(intent.merchantReference));
    expect(await repository.find(storeA, intent.id)).toMatchObject({
      status: 'needs_review',
      reviewReason: 'late_success',
      succeededAt: null,
    });
  });

  it('cannot read or change an intent from a different store', async () => {
    const intent = await pendingIntent();
    expect(await repository.find(storeB, intent.id)).toBeUndefined();
    await expect(
      payments.applyStatus(storeB, intent.id, paid(intent.merchantReference), now),
    ).rejects.toMatchObject({ code: 'PAYMENT_INTENT_NOT_FOUND' });
    expect(await repository.find(storeA, intent.id)).toMatchObject({ status: 'pending' });
  });

  it('verifies a due attempt when no callback arrived', async () => {
    const intent = await pendingIntent();
    const originalClock = clock.now;
    clock.now = () => new Date('2026-11-19T03:01:00.000Z');
    try {
      await verify.handle({ storeId: storeA, paymentIntentId: intent.id });
      await verify.handle({ storeId: storeA, paymentIntentId: intent.id });
    } finally {
      clock.now = originalClock;
    }
    expect(await repository.find(storeA, intent.id)).toMatchObject({
      status: 'succeeded',
      nextCheckAt: null,
    });
  });

  it('requeues the persisted signature after a delivery job is lost', async () => {
    const intent = await pendingIntent();
    const payload = JSON.stringify(intent.merchantReference);
    expect((await deliver(payload)).statusCode).toBe(204);
    const lost = jobs.pop()!;
    const originalClock = clock.now;
    clock.now = () => new Date('2026-11-19T03:02:00.000Z');
    try {
      await callbacks.recoverPending();
      expect(jobs).toContainEqual(lost);
      await verifier.process(lost.webhookEventId, false);
    } finally {
      clock.now = originalClock;
    }
    expect(await receipt(payload)).toMatchObject({ status: 'processed', payload: null });
  });

  it('moves a failed provider check out of the due page so other intents can run', async () => {
    const intent = await pendingIntent();
    const unavailable = new PaymentGatewayService(payments, repository, clock, encryption, [
      {
        ...driver,
        async getStatus() {
          throw new Error('Gateway unavailable');
        },
      },
    ]);
    const originalClock = clock.now;
    clock.now = () => new Date('2026-11-19T03:01:00.000Z');
    try {
      await expect(
        new VerifyPaymentJob(unavailable).handle({ storeId: storeA, paymentIntentId: intent.id }),
      ).rejects.toThrow('Gateway unavailable');
    } finally {
      clock.now = originalClock;
    }
    expect(await repository.find(storeA, intent.id)).toMatchObject({
      status: 'pending',
      nextCheckAt: new Date('2026-11-19T03:01:30.000Z'),
    });
  });

  it('keeps the new check due if an earlier query reports cancellation', async () => {
    const intent = await pendingIntent();
    const firstDue = new Date('2026-11-19T03:01:00.000Z');
    const originalClock = clock.now;
    clock.now = () => firstDue;
    try {
      await payments.recordCallback(storeA, intent.id, 'bkash', {
        eventId: 'new-callback-check',
        merchantReference: intent.merchantReference,
      });
      await payments.applyStatus(storeA, intent.id, { status: 'cancelled' }, firstDue);
    } finally {
      clock.now = originalClock;
    }
    expect(await repository.find(storeA, intent.id)).toMatchObject({
      status: 'pending',
      nextCheckAt: new Date('2026-11-19T03:00:59.999Z'),
    });
  });

  it('expires an intent if its due query returns a different reference after expiry', async () => {
    const intent = await pendingIntent();
    const originalClock = clock.now;
    clock.now = () => new Date('2026-11-19T04:00:00.000Z');
    try {
      await payments.applyStatus(
        storeA,
        intent.id,
        paid('another-order'),
        new Date('2026-11-19T03:01:00.000Z'),
      );
    } finally {
      clock.now = originalClock;
    }
    expect(await repository.find(storeA, intent.id)).toMatchObject({
      status: 'expired',
      nextCheckAt: new Date('2026-11-19T04:04:00.000Z'),
    });
  });

  it('keeps checking past expiry and records a later capture for review', async () => {
    const intent = await pendingIntent();
    const originalClock = clock.now;
    clock.now = () => new Date('2026-11-19T04:00:00.000Z');
    try {
      await payments.applyStatus(
        storeA,
        intent.id,
        { status: 'pending' },
        new Date('2026-11-19T03:01:00.000Z'),
      );
      const expired = await repository.find(storeA, intent.id);
      expect(expired).toMatchObject({
        status: 'expired',
        nextCheckAt: new Date('2026-11-19T04:04:00.000Z'),
      });
      clock.now = () => new Date('2026-11-19T04:04:00.000Z');
      await verify.handle({ storeId: storeA, paymentIntentId: intent.id });
      expect(await repository.find(storeA, intent.id)).toMatchObject({
        status: 'needs_review',
        reviewReason: 'late_success',
        succeededAt: null,
        nextCheckAt: null,
      });
    } finally {
      clock.now = originalClock;
    }
  });

  it('keeps verifying started Nagad payments with their retired shop credentials', async () => {
    const credentialId = await shopCredential(storeA, 'first-shop-merchant', 'sandbox', 'nagad');
    const input = {
      flow: 'shop',
      gateway: 'nagad',
      purpose: 'order_advance',
      credentialId,
      amountPoisha: 12000,
      expiresAt: new Date('2026-11-19T04:00:00.000Z'),
    } as const;
    await expect(payments.create(storeB, input)).rejects.toMatchObject({
      code: 'PAYMENT_CREDENTIAL_UNAVAILABLE',
    });
    const intent = await payments.create(storeA, input);
    await payments.redirected(storeA, intent.id, intent.merchantReference);
    await admin.db
      .update(paymentGatewayCredentials)
      .set({ status: 'disconnected' })
      .where(eq(paymentGatewayCredentials.id, credentialId));
    await expect(payments.create(storeA, input)).rejects.toMatchObject({
      code: 'PAYMENT_CREDENTIAL_UNAVAILABLE',
    });
    const shopGateway = new PaymentGatewayService(payments, repository, clock, encryption, [
      {
        ...driver,
        gateway: 'nagad',
        async getStatus(gatewayPaymentId, merchant) {
          if (
            merchant.flow !== 'shop' ||
            merchant.mode !== 'sandbox' ||
            merchant.credentials.toString() !== 'first-shop-merchant'
          )
            throw new Error('Wrong merchant account');
          return driver.getStatus(gatewayPaymentId, merchant);
        },
      },
    ]);
    const originalClock = clock.now;
    clock.now = () => new Date('2026-11-19T03:01:00.000Z');
    try {
      await shopGateway.verify(storeA, intent.id);
    } finally {
      clock.now = originalClock;
    }
    expect(await repository.find(storeA, intent.id)).toMatchObject({ status: 'succeeded' });
  });

  it('settles only a matching billing line and leaves mismatches for review', async () => {
    const matched = await pendingIntent();
    const unmatched = await pendingIntent();
    await applyCurrent(storeA, matched.id, paid(matched.merchantReference));
    await applyCurrent(storeA, unmatched.id, paid(unmatched.merchantReference));
    await admin.db.insert(gatewaySettlementLines).values([
      {
        gateway: 'bkash',
        gatewayTransactionId: matched.merchantReference,
        amountPoisha: 12000,
        settlementDate: '2026-11-19',
      },
      {
        gateway: 'bkash',
        gatewayTransactionId: unmatched.merchantReference,
        amountPoisha: 11999,
        settlementDate: '2026-11-19',
      },
    ]);
    const jobs = new PaymentJobsService(
      callbackRepository,
      new PaymentSettlementsRepository(database),
      {} as StoresService,
      clock,
      {} as Queue,
    );
    await jobs.reconcile(storeB, '2026-11-19', null);
    const states = () =>
      admin.db
        .select({
          status: gatewaySettlementLines.status,
          id: gatewaySettlementLines.paymentIntentId,
        })
        .from(gatewaySettlementLines)
        .where(
          inArray(gatewaySettlementLines.gatewayTransactionId, [
            matched.merchantReference,
            unmatched.merchantReference,
          ]),
        );
    expect(await states()).toEqual([
      { status: 'unmatched', id: null },
      { status: 'unmatched', id: null },
    ]);
    await jobs.reconcile(storeA, '2026-11-19', null);
    await jobs.reconcile(storeA, '2026-11-19', null);
    expect(await states()).toEqual(
      expect.arrayContaining([
        { status: 'matched', id: matched.id },
        { status: 'unmatched', id: null },
      ]),
    );
    const [settled] = await admin.db
      .select({ settledAt: paymentIntents.settledAt })
      .from(paymentIntents)
      .where(eq(paymentIntents.id, matched.id));
    expect(settled?.settledAt).toEqual(now);
  });

  it('credits a confirmed partial Nagad subscription refund in the same store', async () => {
    const payment = await payments.create(storeA, {
      flow: 'billing',
      gateway: 'nagad',
      purpose: 'subscription',
      amountPoisha: 12000,
      expiresAt: new Date('2026-11-19T04:00:00.000Z'),
    });
    await payments.redirected(storeA, payment.id, payment.merchantReference);
    await applyCurrent(storeA, payment.id, paid(payment.merchantReference));

    const invoiceId = randomUUID();
    await admin.db.insert(invoices).values({
      id: invoiceId,
      storeId: storeA,
      number: invoiceId,
      financialYear: '2026-27',
      lines: [{ name: 'Growth plan', amountPoisha: 10435 }],
      billTo: { name: 'Test shop' },
      subtotalPoisha: 10435,
      vatRateBasisPoints: 1500,
      vatPoisha: 1565,
      totalPoisha: 12000,
      status: 'paid',
      purchaseKind: 'subscription',
      paymentMethod: 'nagad',
    });
    await payments.linkSubscriptionInvoice(storeA, payment.id, invoiceId);
    const billingInvoices = http.get(InvoicesService);
    const service = new RefundsService(
      new RefundsRepository(database, app.db),
      clock,
      [],
      transaction,
      billingInvoices,
    );
    const refund = await service.record(storeA, {
      paymentIntentId: payment.id,
      reason: 'Partial refund recorded in Nagad',
      idempotencyKey: randomUUID(),
      gatewayReference: 'nagad-refund-reference',
      staffUserId: randomUUID(),
      amountPoisha: 3000,
    });
    const notes = await admin.db
      .select()
      .from(invoices)
      .where(eq(invoices.creditedInvoiceId, invoiceId));
    expect(notes).toEqual([
      expect.objectContaining({
        id: refund.id,
        storeId: storeA,
        kind: 'credit_note',
        totalPoisha: 3000,
        vatPoisha: 391,
        purchaseKind: 'subscription',
        paymentMethod: 'nagad',
      }),
    ]);
    await expect(billingInvoices.detail(storeB, refund.id)).rejects.toMatchObject({
      code: 'INVOICE_NOT_FOUND',
    });
  });
});
