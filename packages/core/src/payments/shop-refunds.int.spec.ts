import 'reflect-metadata';
import { randomUUID } from 'node:crypto';

import { Module, type INestApplicationContext } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { afterAll, beforeAll, expect, it } from 'vitest';

import { OwnerIsolationFixture } from '../../test/owner-isolation-fixture';
import { DatabaseModule } from '../platform/database/database.module';
import { PaymentsModule } from './payments.module';
import { ShopRefundsService } from './shop-refunds.service';

class TestModule {}
Module({ imports: [DatabaseModule, PaymentsModule] })(TestModule);

const fixture = new OwnerIsolationFixture();
let app: INestApplicationContext;
let refunds: ShopRefundsService;
let credentialId: string;
let orderNumber = 1;

beforeAll(async () => {
  await fixture.setup();
  app = await NestFactory.createApplicationContext(TestModule, { logger: false });
  refunds = app.get(ShopRefundsService);
  credentialId = randomUUID();
  await fixture.connection.pool.query(
    `insert into payment_gateway_credentials
      (id, store_id, gateway, mode, account_label, ciphertext, key_version)
      values ($1,$2,'nagad','live','Shop merchant','\\x00',1)`,
    [credentialId, fixture.a],
  );
});

afterAll(async () => {
  await app?.close();
  for (const table of [
    'refunds',
    'payment_events',
    'payment_intents',
    'payment_gateway_credentials',
    'orders',
  ])
    await fixture.connection.pool.query(`delete from ${table} where store_id = $1`, [fixture.a]);
  await fixture.close();
});

async function payment(amountPoisha: number, isSandbox = false) {
  const orderId = randomUUID();
  const paymentIntentId = randomUUID();
  await fixture.connection.pool.query(
    `insert into orders (id, store_id, number, source, created_by_type, stage, recipient_name,
       recipient_phone, recipient_address, recipient_district, items_subtotal_poisha, cod_amount_poisha)
       values ($1,$2,$3,'manual','user','to_confirm','Rina','01710000005','Mirpur','Dhaka',$4,$4)`,
    [orderId, fixture.a, orderNumber++, amountPoisha],
  );
  await fixture.connection.pool.query(
    `insert into payment_intents (id, store_id, flow, gateway, purpose, credential_id, order_id,
       amount_poisha, verified_amount_poisha, merchant_reference, status, expires_at, is_sandbox)
       values ($1,$2,'shop','nagad','order_full',$3,$4,$5,$5,$6,'succeeded',now(),$7)`,
    [paymentIntentId, fixture.a, credentialId, orderId, amountPoisha, paymentIntentId, isSandbox],
  );
  return {
    orderId,
    paymentIntentId,
    amountPoisha,
    idempotencyKey: randomUUID(),
    gatewayReference: `Nagad-refund-${paymentIntentId}`,
    reason: 'Returned to the customer in the merchant panel',
    userId: fixture.userA,
    approvedWithTwoFactor: false,
  };
}

it('records a Nagad refund and the actor once across concurrent retries', async () => {
  const input = await payment(6000);
  const [first, retry] = await Promise.all([
    refunds.recordShopRefund(fixture.a, input),
    refunds.recordShopRefund(fixture.a, input),
  ]);
  expect(retry.id).toBe(first.id);
  expect(await fixture.row('payment_intents', input.paymentIntentId)).toMatchObject({
    refunded_poisha: 6000,
    status: 'refunded',
  });
  expect(await fixture.row('refunds', first.id)).toMatchObject({
    requested_by_user_id: fixture.userA,
    reason: input.reason,
    status: 'recorded_manually',
  });
  const { rowCount } = await fixture.connection.pool.query(
    "select id from audit_log where store_id = $1 and entity_id = $2 and action = 'payment.refund_recorded'",
    [fixture.a, input.paymentIntentId],
  );
  expect(rowCount).toBe(1);
  await expect(
    refunds.recordShopRefund(fixture.a, { ...input, amountPoisha: 3000 }),
  ).rejects.toMatchObject({
    code: 'REFUND_REQUEST_CONFLICT',
  });
});

it('caps refunds across separate requests and conceals another shop or order', async () => {
  const input = await payment(6000);
  for (const [storeId, orderId] of [
    [fixture.b, input.orderId],
    [fixture.a, randomUUID()],
  ] as const)
    await expect(refunds.recordShopRefund(storeId, { ...input, orderId })).rejects.toMatchObject({
      code: 'PAYMENT_LINK_NOT_FOUND',
    });
  await refunds.recordShopRefund(fixture.a, { ...input, amountPoisha: 4000 });
  await expect(
    refunds.recordShopRefund(fixture.a, {
      ...input,
      amountPoisha: 1000,
      idempotencyKey: randomUUID(),
    }),
  ).rejects.toMatchObject({ code: 'REFUND_REQUEST_CONFLICT' });
  await expect(
    refunds.recordShopRefund(fixture.a, {
      ...input,
      amountPoisha: 2001,
      idempotencyKey: randomUUID(),
      gatewayReference: 'Nagad-other-refund-reference',
    }),
  ).rejects.toMatchObject({
    code: 'REFUND_AMOUNT_TOO_HIGH',
  });
});

it('requires the owner approval marker above the threshold and excludes sandbox payments', async () => {
  const input = await payment(500001);
  await expect(refunds.recordShopRefund(fixture.a, input)).rejects.toMatchObject({
    code: 'SHOP_REFUND_TWO_FACTOR_REQUIRED',
  });
  const approved = await refunds.recordShopRefund(fixture.a, {
    ...input,
    approvedWithTwoFactor: true,
  });
  expect(await fixture.row('refunds', approved.id)).toMatchObject({
    is_approved_with_two_factor: true,
  });
  await expect(
    refunds.recordShopRefund(fixture.a, await payment(6000, true)),
  ).rejects.toMatchObject({
    code: 'SHOP_PAYMENT_NOT_REFUNDABLE',
  });
});

it('requires a reason and the Nagad refund reference', async () => {
  const input = await payment(6000);
  for (const fields of [{ reason: ' ' }, { gatewayReference: ' ' }])
    await expect(
      refunds.recordShopRefund(fixture.a, { ...input, ...fields }),
    ).rejects.toMatchObject({
      code: 'SHOP_REFUND_DETAILS_INVALID',
    });
  expect(await fixture.row('payment_intents', input.paymentIntentId)).toMatchObject({
    refunded_poisha: 0,
  });
});

it('records a merchant refund receipt at most once in a shop under concurrent requests', async () => {
  const first = await payment(6000);
  const second = await payment(6000);
  const results = await Promise.allSettled([
    refunds.recordShopRefund(fixture.a, first),
    refunds.recordShopRefund(fixture.a, { ...second, gatewayReference: first.gatewayReference }),
  ]);
  expect(results.filter(({ status }) => status === 'fulfilled')).toHaveLength(1);
  expect(results).toContainEqual({
    status: 'rejected',
    reason: expect.objectContaining({ code: 'REFUND_REQUEST_CONFLICT' }),
  });
});
