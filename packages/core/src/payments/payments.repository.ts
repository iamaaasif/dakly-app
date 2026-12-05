import { Inject, Injectable } from '@nestjs/common';
import { and, desc, eq, gt, inArray, isNotNull, isNull, ne, or, sql } from 'drizzle-orm';

import {
  paymentEvents,
  paymentGatewayCredentials,
  paymentIntents,
} from '@dakly/db/schema/payments';
import type { PaymentGateway } from '@dakly/providers/payment/payment-driver';

import { isConstraintViolation } from '../platform/database/error-code';
import type { Transaction } from '../platform/database/scoped-transactions';
import { TenantDatabase } from '../platform/database/tenant-database';

type IntentInsert = typeof paymentIntents.$inferInsert;
type EventInsert = typeof paymentEvents.$inferInsert;
type IntentUpdate = Pick<
  IntentInsert,
  | 'status'
  | 'gatewayPaymentId'
  | 'redirectUrl'
  | 'gatewayTransactionId'
  | 'reviewReason'
  | 'verifiedAmountPoisha'
  | 'succeededAt'
  | 'nextCheckAt'
  | 'checkCount'
  | 'updatedAt'
>;

const intentColumns = {
  id: paymentIntents.id,
  flow: paymentIntents.flow,
  purpose: paymentIntents.purpose,
  invoiceId: paymentIntents.invoiceId,
  orderId: paymentIntents.orderId,
  verifiedAmountPoisha: paymentIntents.verifiedAmountPoisha,
  refundedPoisha: paymentIntents.refundedPoisha,
  reservedRefundPoisha: paymentIntents.reservedRefundPoisha,
  gateway: paymentIntents.gateway,
  credentialId: paymentIntents.credentialId,
  amountPoisha: paymentIntents.amountPoisha,
  createdAt: paymentIntents.createdAt,
  updatedAt: paymentIntents.updatedAt,
  currency: paymentIntents.currency,
  merchantReference: paymentIntents.merchantReference,
  shortCode: paymentIntents.shortCode,
  gatewayPaymentId: paymentIntents.gatewayPaymentId,
  gatewayTransactionId: paymentIntents.gatewayTransactionId,
  redirectUrl: paymentIntents.redirectUrl,
  subscriptionTerms: paymentIntents.subscriptionTerms,
  status: paymentIntents.status,
  reviewReason: paymentIntents.reviewReason,
  isSandbox: paymentIntents.isSandbox,
  expiresAt: paymentIntents.expiresAt,
  voidedAt: paymentIntents.voidedAt,
  succeededAt: paymentIntents.succeededAt,
  nextCheckAt: paymentIntents.nextCheckAt,
  checkCount: paymentIntents.checkCount,
};

const nagadCredentialStatus = {
  id: paymentGatewayCredentials.id,
  mode: paymentGatewayCredentials.mode,
  status: paymentGatewayCredentials.status,
};

@Injectable()
export class PaymentsRepository {
  constructor(@Inject(TenantDatabase) private readonly database: TenantDatabase) {}

  async insert(storeId: string, values: Omit<IntentInsert, 'storeId'>) {
    const intents = await this.database.forStore(storeId, (tx) =>
      tx
        .insert(paymentIntents)
        .values({ ...values, storeId })
        .returning(intentColumns),
    );
    return intents[0];
  }

  async find(storeId: string, id: string, lock = false) {
    const [intent] = await this.database.forStore(storeId, (tx) => {
      const query = tx
        .select(intentColumns)
        .from(paymentIntents)
        .where(and(eq(paymentIntents.storeId, storeId), eq(paymentIntents.id, id)));
      return lock ? query.for('no key update') : query;
    });
    return intent;
  }

  async subscriptionCheckout(storeId: string, now: Date, after?: Date) {
    const [intent] = await this.database.forStore(storeId, (tx) =>
      tx
        .select(intentColumns)
        .from(paymentIntents)
        .where(
          and(
            eq(paymentIntents.storeId, storeId),
            eq(paymentIntents.flow, 'billing'),
            eq(paymentIntents.purpose, 'subscription'),
            after ? gt(paymentIntents.createdAt, after) : undefined,
            isNull(paymentIntents.invoiceId),
            or(
              and(
                eq(paymentIntents.status, 'succeeded'),
                isNotNull(paymentIntents.subscriptionTerms),
              ),
              and(
                inArray(paymentIntents.status, ['created', 'pending']),
                gt(paymentIntents.expiresAt, now),
              ),
            ),
          ),
        )
        .orderBy(desc(paymentIntents.createdAt))
        .limit(1),
    );
    return intent;
  }

  async hasUnappliedSubscriptionPayment(storeId: string): Promise<boolean> {
    const [row] = await this.database.forStore(storeId, (tx) =>
      tx
        .select({ id: paymentIntents.id })
        .from(paymentIntents)
        .where(
          and(
            eq(paymentIntents.storeId, storeId),
            eq(paymentIntents.flow, 'billing'),
            eq(paymentIntents.purpose, 'subscription'),
            isNull(paymentIntents.invoiceId),
            or(
              inArray(paymentIntents.status, ['created', 'pending']),
              and(
                eq(paymentIntents.status, 'succeeded'),
                isNotNull(paymentIntents.subscriptionTerms),
              ),
            ),
          ),
        )
        .limit(1)
        .for('no key update'),
    );
    return Boolean(row);
  }

  async nagadCredentials(storeId: string) {
    return this.database.forStore(storeId, (tx) =>
      tx
        .select(nagadCredentialStatus)
        .from(paymentGatewayCredentials)
        .where(
          and(
            eq(paymentGatewayCredentials.storeId, storeId),
            eq(paymentGatewayCredentials.gateway, 'nagad'),
            ne(paymentGatewayCredentials.status, 'disconnected'),
          ),
        )
        .orderBy(paymentGatewayCredentials.mode),
    );
  }

  async insertNagadCredential(
    storeId: string,
    input: Pick<
      typeof paymentGatewayCredentials.$inferInsert,
      'mode' | 'ciphertext' | 'keyVersion' | 'connectedByUserId'
    >,
  ) {
    const [saved] = await this.database.forStore(storeId, (tx) =>
      tx
        .insert(paymentGatewayCredentials)
        .values({ ...input, storeId, gateway: 'nagad', accountLabel: 'Nagad' })
        .onConflictDoNothing()
        .returning(nagadCredentialStatus),
    );
    return saved;
  }

  async retireNagadCredential(storeId: string, id: string, now: Date) {
    const [retired] = await this.database.forStore(storeId, (tx) =>
      tx
        .update(paymentGatewayCredentials)
        .set({ status: 'disconnected', updatedAt: now })
        .where(
          and(
            eq(paymentGatewayCredentials.storeId, storeId),
            eq(paymentGatewayCredentials.id, id),
            eq(paymentGatewayCredentials.gateway, 'nagad'),
            ne(paymentGatewayCredentials.status, 'disconnected'),
          ),
        )
        .returning({ mode: paymentGatewayCredentials.mode }),
    );
    return retired;
  }

  credential(storeId: string, id: string, gateway: PaymentGateway) {
    return this.findCredential(storeId, id, gateway, ['connected']);
  }

  credentialForVerification(storeId: string, id: string, gateway: PaymentGateway) {
    // A payment that already opened Nagad's checkout keeps its original keys.
    return this.findCredential(
      storeId,
      id,
      gateway,
      gateway === 'nagad' ? ['connected', 'disconnected'] : ['connected'],
    );
  }

  private async findCredential(
    storeId: string,
    id: string,
    gateway: PaymentGateway,
    statuses: ('connected' | 'disconnected')[],
  ) {
    const [credential] = await this.database.forStore(storeId, (tx) =>
      tx
        .select({
          mode: paymentGatewayCredentials.mode,
          status: paymentGatewayCredentials.status,
          ciphertext: paymentGatewayCredentials.ciphertext,
          keyVersion: paymentGatewayCredentials.keyVersion,
        })
        .from(paymentGatewayCredentials)
        .where(
          and(
            eq(paymentGatewayCredentials.storeId, storeId),
            eq(paymentGatewayCredentials.id, id),
            eq(paymentGatewayCredentials.gateway, gateway),
            inArray(paymentGatewayCredentials.status, statuses),
          ),
        ),
    );
    return credential;
  }

  async linkSubscriptionInvoice(storeId: string, intentId: string, invoiceId: string) {
    const linked = await this.database.forStore(storeId, (tx) =>
      tx
        .update(paymentIntents)
        .set({ invoiceId })
        .where(
          and(
            eq(paymentIntents.storeId, storeId),
            eq(paymentIntents.id, intentId),
            eq(paymentIntents.flow, 'billing'),
            eq(paymentIntents.purpose, 'subscription'),
            eq(paymentIntents.status, 'succeeded'),
            isNull(paymentIntents.invoiceId),
          ),
        )
        .returning({ id: paymentIntents.id }),
    );
    return linked.length === 1;
  }

  async update(
    storeId: string,
    id: string,
    status: NonNullable<IntentInsert['status']>,
    values: IntentUpdate,
  ) {
    const write = (tx: Transaction) =>
      tx
        .update(paymentIntents)
        .set(values)
        .where(
          and(
            eq(paymentIntents.storeId, storeId),
            eq(paymentIntents.id, id),
            eq(paymentIntents.status, status),
          ),
        )
        .returning({ id: paymentIntents.id });
    return this.database.forStore(storeId, async (tx) => {
      try {
        const [row] = values.gatewayTransactionId ? await tx.transaction(write) : await write(tx);
        return row ? 'updated' : 'unchanged';
      } catch (error) {
        if (isConstraintViolation(error, '23505', 'payment_intents_gateway_transaction_id_key'))
          return 'duplicate';
        throw error;
      }
    });
  }

  async appendEvent(storeId: string, values: Omit<EventInsert, 'storeId'>) {
    const [event] = await this.database.forStore(storeId, (tx) =>
      tx
        .insert(paymentEvents)
        .values({ ...values, storeId })
        .onConflictDoNothing({
          target: [paymentEvents.gateway, paymentEvents.gatewayEventId],
        })
        .returning({ id: paymentEvents.id }),
    );
    return event;
  }

  billingHistory(storeId: string, limit: number, cursor?: string) {
    return this.database.forStore(storeId, (tx) => {
      const billing = and(eq(paymentIntents.storeId, storeId), eq(paymentIntents.flow, 'billing'));
      const before = cursor
        ? sql`(${paymentIntents.createdAt}, ${paymentIntents.id}) < (${tx
            .select({ createdAt: paymentIntents.createdAt, id: paymentIntents.id })
            .from(paymentIntents)
            .where(and(billing, eq(paymentIntents.id, cursor)))})`
        : undefined;
      return tx
        .select({
          id: paymentIntents.id,
          invoiceId: paymentIntents.invoiceId,
          purpose: paymentIntents.purpose,
          gateway: paymentIntents.gateway,
          status: paymentIntents.status,
          amountPoisha: paymentIntents.amountPoisha,
          verifiedAmountPoisha: paymentIntents.verifiedAmountPoisha,
          refundedPoisha: paymentIntents.refundedPoisha,
          isSandbox: paymentIntents.isSandbox,
          createdAt: paymentIntents.createdAt,
        })
        .from(paymentIntents)
        .where(and(billing, before))
        .orderBy(desc(paymentIntents.createdAt), desc(paymentIntents.id))
        .limit(limit);
    });
  }

  listForOrder(storeId: string, orderId: string, lock = false) {
    return this.database.forStore(storeId, (tx) => {
      const query = tx
        .select(intentColumns)
        .from(paymentIntents)
        .where(and(eq(paymentIntents.storeId, storeId), eq(paymentIntents.orderId, orderId)))
        .orderBy(lock ? paymentIntents.id : desc(paymentIntents.createdAt));
      return lock ? query.for('no key update') : query;
    });
  }

  // A link that has not been paid yet stops taking new attempts; one already at the gateway can
  // still settle and then goes to review.
  async voidUnpaid(storeId: string, where: { orderId: string; id?: string }, now: Date) {
    const rows = await this.database.forStore(storeId, (tx) =>
      tx
        .update(paymentIntents)
        .set({ voidedAt: now, updatedAt: now })
        .where(
          and(
            eq(paymentIntents.storeId, storeId),
            eq(paymentIntents.orderId, where.orderId),
            where.id ? eq(paymentIntents.id, where.id) : undefined,
            inArray(paymentIntents.status, ['created', 'pending']),
            isNull(paymentIntents.voidedAt),
          ),
        )
        .returning({ id: paymentIntents.id }),
    );
    return rows.length;
  }

  // What the shop actually holds for an order: verified money less refunds.
  async receivedForOrder(storeId: string, orderId: string) {
    const [row] = await this.database.forStore(storeId, (tx) =>
      tx
        .select({
          received: sql<string>`coalesce(sum(${paymentIntents.verifiedAmountPoisha} - ${paymentIntents.refundedPoisha}), 0)::text`,
        })
        .from(paymentIntents)
        .where(
          and(
            eq(paymentIntents.storeId, storeId),
            eq(paymentIntents.orderId, orderId),
            eq(paymentIntents.isSandbox, false),
            inArray(paymentIntents.status, ['succeeded', 'partially_refunded', 'refunded']),
          ),
        ),
    );
    return Number(row?.received ?? 0);
  }
}
