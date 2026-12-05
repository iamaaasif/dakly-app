import 'reflect-metadata';
import { randomUUID } from 'node:crypto';

import { Module, type INestApplicationContext } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { OwnerIsolationFixture } from '../../test/owner-isolation-fixture';
import { DatabaseModule } from '../platform/database/database.module';
import { OrderPaymentLinksService } from './order-payment-links.service';
import { PaymentsModule } from './payments.module';
import { PaymentsRepository } from './payments.repository';
import { PaymentsService } from './payments.service';

class TestModule {}
Module({ imports: [DatabaseModule, PaymentsModule] })(TestModule);

// Order total: 3,750 + 60 delivery = 3,810 taka.
describe('Order payment links (Postgres)', () => {
  const f = new OwnerIsolationFixture();
  let app: INestApplicationContext;
  let links: OrderPaymentLinksService;
  let payments: PaymentsService;
  let repository: PaymentsRepository;
  let number = 5001;
  let credentialId: string;

  beforeAll(async () => {
    await f.setup();
    app = await NestFactory.createApplicationContext(TestModule, {
      logger: false,
      abortOnError: false,
    });
    links = app.get(OrderPaymentLinksService);
    payments = app.get(PaymentsService);
    repository = app.get(PaymentsRepository);
    credentialId = randomUUID();
    await f.connection.pool.query(
      `insert into payment_gateway_credentials (id,store_id,gateway,mode,account_label,ciphertext,key_version)
       values ($1,$2,'nagad','live','Shop merchant','\\x00',1)`,
      [credentialId, f.a],
    );
  });

  afterAll(async () => {
    for (const table of ['payment_events', 'payment_intents', 'payment_gateway_credentials'])
      await f.connection.pool.query(`delete from ${table} where store_id=any($1::uuid[])`, [
        [f.a, f.b],
      ]);
    for (const table of ['audit_log', 'notifications', 'orders', 'outbox_events'])
      await f.connection.pool.query(`delete from ${table} where store_id=any($1::uuid[])`, [
        [f.a, f.b],
      ]);
    await app.close();
    await f.close();
  });

  async function order(storeId = f.a, stage = 'to_confirm') {
    const id = randomUUID();
    await f.connection.pool.query(
      `insert into orders (id,store_id,number,source,created_by_type,stage,recipient_name,
        recipient_phone,recipient_address,recipient_district,payment_status,advance_paid_poisha,
        items_subtotal_poisha,delivery_charge_poisha,cod_amount_poisha)
        values ($1,$2,$3,'manual','user',$4,'Rahim','01710000005','Mirpur','Dhaka','cod_pending',0,375000,6000,381000)`,
      [id, storeId, number++, stage],
    );
    return id;
  }

  const link = (orderId: string, input: Record<string, unknown> = {}) =>
    links.create(
      f.a,
      orderId,
      { gateway: 'nagad', credentialId, kind: 'advance', expiresInHours: 24, ...input } as never,
      f.userA,
    );

  async function pay(intentId: string, amountPoisha: number) {
    const intent = (await repository.find(f.a, intentId))!;
    if (intent.status === 'created') await payments.redirected(f.a, intentId, `gw-${intentId}`);
    const pending = (await repository.find(f.a, intentId))!;
    await payments.applyStatus(
      f.a,
      intentId,
      {
        status: 'paid',
        merchantReference: intent.merchantReference,
        amountPoisha,
        currency: 'BDT',
        transactionId: `trx-${intentId}`,
      },
      pending.nextCheckAt!,
    );
    await links.recordPaid(f.a, intentId);
  }

  it.each(['bkash', 'city_bank'])(
    'refuses a new %s payment link before changing the order',
    async (gateway) => {
      const orderId = await order();
      await expect(link(orderId, { gateway })).rejects.toMatchObject({
        code: 'PAYMENT_GATEWAY_COMING_SOON',
      });
      expect(await f.row('orders', orderId)).toMatchObject({ payment_status: 'cod_pending' });
    },
  );

  it('asks for the delivery charge and marks the order as waiting for an advance', async () => {
    const orderId = await order();
    const created = await link(orderId);
    expect(created).toMatchObject({ amountPoisha: 6000, kind: 'advance', status: 'created' });
    expect(await f.row('orders', orderId)).toMatchObject({ payment_status: 'advance_requested' });
  });

  it('refuses an advance above what is unpaid and writes no link', async () => {
    const orderId = await order();
    await expect(link(orderId, { amountPoisha: 381001 })).rejects.toThrow('no more than');
    expect(await links.list(f.a, orderId)).toEqual([]);
  });

  it('voids the older unpaid link when a new one is made', async () => {
    const orderId = await order();
    const first = await link(orderId);
    const second = await link(orderId, { amountPoisha: 10000 });
    const listed = await links.list(f.a, orderId);
    expect(listed.find(({ id }) => id === first.id)?.isVoided).toBe(true);
    expect(listed.find(({ id }) => id === second.id)).toMatchObject({
      isVoided: false,
      amountPoisha: 10000,
    });
  });

  it('keeps a legacy manual advance when replacing a link never sent to Nagad', async () => {
    const orderId = await order();
    const old = await link(orderId);
    await f.connection.pool.query(
      'update orders set advance_paid_poisha=3000, manual_advance_paid_poisha=null, cod_amount_poisha=378000 where id=$1',
      [orderId],
    );

    const replacement = await link(orderId, { kind: 'full' });
    expect(replacement.amountPoisha).toBe(378000);
    expect(await f.row('orders', orderId)).toMatchObject({ manual_advance_paid_poisha: 3000 });
    expect(await f.row('payment_intents', old.id)).toMatchObject({ voided_at: expect.any(String) });
    await pay(replacement.id, 378000);
    expect(await f.row('orders', orderId)).toMatchObject({
      payment_status: 'paid',
      advance_paid_poisha: 381000,
      cod_amount_poisha: 0,
    });
  });

  it('leaves a legacy balance untouched when the earlier link reached Nagad', async () => {
    const orderId = await order();
    const old = await link(orderId);
    await payments.redirected(f.a, old.id, `gw-${old.id}`);
    await f.connection.pool.query('update orders set manual_advance_paid_poisha=null where id=$1', [
      orderId,
    ]);

    await expect(link(orderId)).rejects.toMatchObject({ code: 'ORDER_ADVANCE_BREAKDOWN_REQUIRED' });
    expect(await f.row('orders', orderId)).toMatchObject({ manual_advance_paid_poisha: null });
    expect(await f.row('payment_intents', old.id)).toMatchObject({ voided_at: null });
  });

  it('recovers a legacy manual advance after an earlier sandbox payment', async () => {
    const orderId = await order();
    const sandboxCredentialId = randomUUID();
    await f.connection.pool.query(
      `insert into payment_gateway_credentials (id,store_id,gateway,mode,account_label,ciphertext,key_version)
       values ($1,$2,'nagad','sandbox','Sandbox merchant','\\x00',1)`,
      [sandboxCredentialId, f.a],
    );
    const sandboxLink = await link(orderId, { credentialId: sandboxCredentialId });
    await pay(sandboxLink.id, 6000);
    await f.connection.pool.query(
      'update orders set advance_paid_poisha=3000, manual_advance_paid_poisha=null, cod_amount_poisha=378000 where id=$1',
      [orderId],
    );

    const liveLink = await link(orderId, { kind: 'full' });
    expect(liveLink.amountPoisha).toBe(378000);
    await pay(liveLink.id, 378000);
    expect(await f.row('orders', orderId)).toMatchObject({
      manual_advance_paid_poisha: 3000,
      advance_paid_poisha: 381000,
      cod_amount_poisha: 0,
    });
  });

  it.each(['cancelled', 'failed'] as const)(
    'recovers a legacy manual advance only after a definite Nagad cancellation (%s)',
    async (status) => {
      const orderId = await order();
      const old = await link(orderId);
      await payments.redirected(f.a, old.id, `gw-${old.id}`);
      const pending = (await repository.find(f.a, old.id))!;
      await payments.applyStatus(f.a, old.id, { status }, pending.nextCheckAt!);
      await f.connection.pool.query(
        'update orders set advance_paid_poisha=3000, manual_advance_paid_poisha=null, cod_amount_poisha=378000 where id=$1',
        [orderId],
      );

      const replacement = link(orderId, { kind: 'full' });
      if (status === 'cancelled') {
        await expect(replacement).resolves.toMatchObject({ amountPoisha: 378000 });
        expect(await f.row('orders', orderId)).toMatchObject({ manual_advance_paid_poisha: 3000 });
      } else {
        await expect(replacement).rejects.toMatchObject({
          code: 'ORDER_ADVANCE_BREAKDOWN_REQUIRED',
        });
        expect(await f.row('orders', orderId)).toMatchObject({ manual_advance_paid_poisha: null });
      }
    },
  );

  async function markLegacy(orderId: string, amountPoisha = 6000) {
    await f.connection.pool.query(
      `update orders set manual_advance_paid_poisha=null, advance_paid_poisha=$2,
        cod_amount_poisha=381000-$2::bigint where id=$1`,
      [orderId, amountPoisha],
    );
  }

  const originalReceipt = { manualAdvancePaidPoisha: 3000, evidenceReference: 'ORDER-REC-42' };
  const reconcile = (orderId: string, evidence = originalReceipt) =>
    links.reconcileLegacyAdvance(f.a, orderId, f.userA, evidence);

  it('replaces the old aggregate with the original manual advance and verified Nagad funds once', async () => {
    const orderId = await order();
    const old = await link(orderId);
    await pay(old.id, 6000);
    await markLegacy(orderId);

    await expect(links.legacyReconciliation(f.a, orderId, f.userA)).resolves.toEqual({
      status: 'needs_manual_evidence',
      gatewayAdvancePoisha: 6000,
    });
    const outcomes = await Promise.all([reconcile(orderId), reconcile(orderId)]);
    expect(outcomes).toEqual(
      Array(2).fill({ status: 'reconciled', advancePaidPoisha: 9000, codAmountPoisha: 372000 }),
    );
    expect(await f.row('orders', orderId)).toMatchObject({
      manual_advance_paid_poisha: 3000,
      advance_paid_poisha: 9000,
      cod_amount_poisha: 372000,
    });
    const { rows } = await f.connection.pool.query(
      "select actor_user_id,reason from audit_log where entity_id=$1 and action='order.advance_reconciled'",
      [orderId],
    );
    expect(rows).toEqual([
      { actor_user_id: f.userA, reason: 'Original advance record ORDER-REC-42' },
    ]);
    await expect(
      reconcile(orderId, { ...originalReceipt, manualAdvancePaidPoisha: 5000 }),
    ).rejects.toMatchObject({ code: 'ORDER_LEGACY_ADVANCE_CONFLICT' });
    await expect(
      reconcile(orderId, { ...originalReceipt, evidenceReference: 'OTHER-RECORD-12' }),
    ).rejects.toMatchObject({ code: 'ORDER_LEGACY_ADVANCE_CONFLICT' });
  });

  it('keeps a pending gateway payment waiting and leaves the legacy amount unchanged', async () => {
    const orderId = await order();
    const old = await link(orderId);
    await payments.redirected(f.a, old.id, `gw-${old.id}`);
    await markLegacy(orderId, 3000);

    await expect(links.legacyReconciliation(f.a, orderId, f.userA)).resolves.toEqual({
      status: 'waiting_for_gateway',
      unresolvedPayments: 1,
    });
    await expect(reconcile(orderId)).resolves.toEqual({
      status: 'waiting_for_gateway',
      unresolvedPayments: 1,
    });
    expect(await f.row('orders', orderId)).toMatchObject({
      manual_advance_paid_poisha: null,
      advance_paid_poisha: 3000,
    });
    await expect(link(orderId)).rejects.toMatchObject({ code: 'ORDER_ADVANCE_BREAKDOWN_REQUIRED' });
    await pay(old.id, 6000);
    await expect(reconcile(orderId)).resolves.toEqual({
      status: 'reconciled',
      advancePaidPoisha: 9000,
      codAmountPoisha: 372000,
    });
  });

  it('accepts a documented zero manual advance after a terminal Nagad cancellation', async () => {
    const orderId = await order();
    const old = await link(orderId);
    await payments.redirected(f.a, old.id, `gw-${old.id}`);
    const pending = (await repository.find(f.a, old.id))!;
    await payments.applyStatus(f.a, old.id, { status: 'cancelled' }, pending.nextCheckAt!);
    await markLegacy(orderId, 0);

    await expect(
      reconcile(orderId, { ...originalReceipt, manualAdvancePaidPoisha: 0 }),
    ).resolves.toEqual({ status: 'reconciled', advancePaidPoisha: 0, codAmountPoisha: 381000 });
  });

  it('queues a recheck once and accepts only a definite cancellation for an expired Nagad intent', async () => {
    const orderId = await order();
    const old = await link(orderId);
    await payments.redirected(f.a, old.id, `gw-${old.id}`);
    await markLegacy(orderId, 0);
    await f.connection.pool.query(
      `update payment_intents set status='expired', next_check_at=null,
       updated_at=now()-interval '5 minutes' where id=$1`,
      [old.id],
    );
    const queue = () => links.recheckLegacyAdvance(f.a, orderId, f.userA);

    await expect(queue()).resolves.toEqual({ scheduledPayments: 1 });
    await expect(queue()).resolves.toEqual({ scheduledPayments: 0 });
    const { rows } = await f.connection.pool.query(
      "select payload from outbox_events where type='payment.verification_requested' and store_id=$1",
      [f.a],
    );
    expect(rows).toContainEqual({ payload: expect.objectContaining({ paymentIntentId: old.id }) });
    const due = (await repository.find(f.a, old.id))!.nextCheckAt!;
    await payments.applyStatus(f.a, old.id, { status: 'failed' }, due);
    expect(await f.row('payment_intents', old.id)).toMatchObject({ status: 'expired' });
    await expect(reconcile(orderId)).resolves.toMatchObject({ status: 'waiting_for_gateway' });

    await f.connection.pool.query(
      "update payment_intents set next_check_at=null,updated_at=now()-interval '5 minutes' where id=$1",
      [old.id],
    );
    await expect(queue()).resolves.toEqual({ scheduledPayments: 1 });
    const next = (await repository.find(f.a, old.id))!.nextCheckAt!;
    await payments.applyStatus(f.a, old.id, { status: 'cancelled' }, next);
    expect(await f.row('payment_intents', old.id)).toMatchObject({ status: 'cancelled' });
    await expect(reconcile(orderId)).resolves.toMatchObject({ status: 'reconciled' });
  });

  it('keeps a gateway amount mismatch in review without counting the reported amount', async () => {
    const orderId = await order();
    const old = await link(orderId);
    await pay(old.id, 5999);
    await markLegacy(orderId, 0);

    await expect(reconcile(orderId)).resolves.toEqual({
      status: 'waiting_for_gateway',
      unresolvedPayments: 1,
    });
    await expect(links.recheckLegacyAdvance(f.a, orderId, f.userA)).resolves.toEqual({
      scheduledPayments: 0,
    });
    expect(await f.row('orders', orderId)).toMatchObject({ manual_advance_paid_poisha: null });
  });

  it('waits for the gateway row lock and uses the refund recorded while it waited', async () => {
    const orderId = await order();
    const old = await link(orderId);
    await pay(old.id, 6000);
    await markLegacy(orderId);
    const writer = await f.connection.pool.connect();
    try {
      await writer.query('begin');
      await writer.query(
        "update payment_intents set refunded_poisha=1000,status='partially_refunded' where id=$1",
        [old.id],
      );
      const {
        rows: [backend],
      } = await writer.query<{ pid: number }>('select pg_backend_pid() as pid');
      const pending = reconcile(orderId);
      await expect
        .poll(async () => {
          const blocked = await f.connection.pool.query(
            'select 1 from pg_stat_activity where $1::int=any(pg_blocking_pids(pid))',
            [backend?.pid],
          );
          return blocked.rowCount;
        })
        .toBe(1);
      await writer.query('commit');
      await expect(pending).resolves.toEqual({
        status: 'reconciled',
        advancePaidPoisha: 8000,
        codAmountPoisha: 373000,
      });
    } finally {
      await writer.query('rollback');
      writer.release();
    }
  });

  it('rejects an over-total legacy breakdown and does not write an audit entry', async () => {
    const orderId = await order();
    const old = await link(orderId);
    await pay(old.id, 6000);
    await markLegacy(orderId);

    await expect(
      reconcile(orderId, { ...originalReceipt, manualAdvancePaidPoisha: 380000 }),
    ).rejects.toMatchObject({ code: 'ORDER_LEGACY_ADVANCE_TOTAL_INVALID' });
    expect(await f.row('orders', orderId)).toMatchObject({
      manual_advance_paid_poisha: null,
      advance_paid_poisha: 6000,
    });
    const { rowCount } = await f.connection.pool.query(
      "select 1 from audit_log where entity_id=$1 and action='order.advance_reconciled'",
      [orderId],
    );
    expect(rowCount).toBe(0);
  });

  it('rejects a foreign order and a caller without the shop refund capability', async () => {
    const foreignOrder = await order(f.b);
    await expect(reconcile(foreignOrder)).rejects.toMatchObject({ code: 'ORDER_NOT_FOUND' });
    await expect(links.legacyReconciliation(f.a, foreignOrder, f.userA)).rejects.toMatchObject({
      code: 'ORDER_NOT_FOUND',
    });
    await expect(
      links.reconcileLegacyAdvance(f.a, foreignOrder, f.userB, originalReceipt),
    ).rejects.toMatchObject({ code: 'SHOP_REFUND_FORBIDDEN' });
  });

  it('records a verified advance on the order once, however often the job runs', async () => {
    const orderId = await order();
    const created = await link(orderId);
    await pay(created.id, 6000);
    await links.recordPaid(f.a, created.id);
    expect(await f.row('orders', orderId)).toMatchObject({
      payment_status: 'advance_paid',
      advance_paid_poisha: 6000,
      cod_amount_poisha: 375000,
    });
  });

  it('marks the order paid after a full payment', async () => {
    const orderId = await order();
    const created = await link(orderId, { kind: 'full' });
    expect(created.amountPoisha).toBe(381000);
    await pay(created.id, 381000);
    expect(await f.row('orders', orderId)).toMatchObject({
      payment_status: 'paid',
      cod_amount_poisha: 0,
    });
  });

  it('shows refund due when the order was cancelled before the payment landed', async () => {
    const orderId = await order();
    const created = await link(orderId);
    await f.connection.pool.query(
      "update orders set stage='cancelled', cancel_reason='not_confirmed', cancelled_at=now() where id=$1",
      [orderId],
    );
    await pay(created.id, 6000);
    expect(await f.row('orders', orderId)).toMatchObject({ payment_status: 'refund_due' });
  });

  it('refuses a link for an order in another shop', async () => {
    const other = await order(f.b);
    await expect(link(other)).rejects.toThrow('Order not found');
  });

  it('refuses a link for a delivered order', async () => {
    await expect(link(await order(f.a, 'delivered'))).rejects.toThrow('cannot take a payment link');
  });
});
