import { Inject, Injectable } from '@nestjs/common';

import type { AuditEntry } from '@dakly/contracts/audit';
import type {
  CreateOrderPaymentLink,
  LegacyOrderReconciliation,
  OrderPaymentLink,
  ReconcileLegacyOrderAdvance,
} from '@dakly/contracts/payments';

import { ChatOrdersService } from '../orders/chat-orders.service';
import { OrderAdvancesService, type LegacyGatewayEvidence } from '../orders/order-advances.service';
import { Clock } from '../platform/clock';
import { loadEnv } from '../platform/config/env';
import { StoreTransaction } from '../platform/database/store-transaction';
import { AppError } from '../platform/errors/app-error';
import { HOUR_MS } from '../platform/time';
import { TeamService } from '../team/team.service';
import { LegacyNagadRecheckService } from './legacy-nagad-recheck.service';
import { orderLinkAmount } from './order-link-amount';
import { PAYMENT_ERRORS } from './payments.errors';
import { PaymentsRepository } from './payments.repository';
import { PaymentsService } from './payments.service';

type Intent = NonNullable<Awaited<ReturnType<PaymentsRepository['find']>>>;

const orderPurposes: readonly string[] = ['order_advance', 'order_full'];

@Injectable()
export class OrderPaymentLinksService {
  constructor(
    @Inject(PaymentsService) private readonly payments: PaymentsService,
    @Inject(PaymentsRepository) private readonly repository: PaymentsRepository,
    @Inject(OrderAdvancesService) private readonly orders: OrderAdvancesService,
    @Inject(StoreTransaction) private readonly transaction: StoreTransaction,
    @Inject(Clock) private readonly clock: Clock,
    @Inject(ChatOrdersService) private readonly chatOrders: ChatOrdersService,
    @Inject(TeamService) private readonly team: TeamService,
    @Inject(LegacyNagadRecheckService) private readonly legacyChecks: LegacyNagadRecheckService,
  ) {}

  // A new link voids the unpaid ones for the order, so only one amount is ever open (PAY-R7).
  async create(storeId: string, orderId: string, input: CreateOrderPaymentLink, userId: string) {
    this.payments.requireAvailableGateway(input.gateway);
    return this.transaction.run(storeId, async () => {
      const order = await this.orders.requestAdvance(storeId, orderId, () =>
        this.hasUnreconciledCheckout(storeId, orderId),
      );
      const amountPoisha = orderLinkAmount(input, order);
      const now = this.clock.now();
      await this.repository.voidUnpaid(storeId, { orderId }, now);
      const intent = await this.payments.create(
        storeId,
        {
          flow: 'shop',
          purpose: input.kind === 'full' ? 'order_full' : 'order_advance',
          gateway: input.gateway,
          credentialId: input.credentialId,
          orderId,
          amountPoisha,
          expiresAt: new Date(now.getTime() + input.expiresInHours * HOUR_MS),
        },
        userId,
      );
      return toLink(intent);
    });
  }

  createDeliveryAdvanceForBuyer(storeId: string, contactId: string, number: number) {
    return this.transaction.run(storeId, async () => {
      const orderId = await this.chatOrders.deliveryAdvanceOrderId(storeId, contactId, number);
      const account = (await this.repository.nagadCredentials(storeId)).find(
        ({ status, mode }) => status === 'connected' && mode === 'live',
      );
      if (!account)
        throw new AppError(
          'PAYMENT_CREDENTIAL_UNAVAILABLE',
          PAYMENT_ERRORS.PAYMENT_CREDENTIAL_UNAVAILABLE,
        );
      const order = await this.orders.requestAdvance(
        storeId,
        orderId,
        () => this.hasUnreconciledCheckout(storeId, orderId),
        contactId,
      );
      if (order.advancePaidPoisha > 0)
        throw new AppError('PAYMENT_LINK_NOT_FOUND', PAYMENT_ERRORS.PAYMENT_LINK_NOT_FOUND);
      const amountPoisha = orderLinkAmount({ kind: 'advance' }, order);
      const now = this.clock.now();
      const intents = await this.repository.listForOrder(storeId, orderId);
      const open = reusableAdvance(intents, { now, amountPoisha, credentialId: account.id });
      if (open) return toLink(open);
      const intent = await this.payments.create(storeId, {
        flow: 'shop',
        gateway: 'nagad',
        purpose: 'order_advance',
        credentialId: account.id,
        orderId,
        amountPoisha,
        expiresAt: new Date(now.getTime() + 24 * HOUR_MS),
      });
      return toLink(intent);
    });
  }

  async list(storeId: string, orderId: string): Promise<OrderPaymentLink[]> {
    const intents = await this.repository.listForOrder(storeId, orderId);
    if (!intents.length) return [];
    const canRefund = await this.orders.hasAdvanceBreakdown(storeId, orderId);
    return intents.map((intent) => toLink(intent, canRefund));
  }

  async legacyReconciliation(
    storeId: string,
    orderId: string,
    userId: string,
  ): Promise<LegacyOrderReconciliation> {
    await this.requireLegacyReconciliationAccess(storeId, userId);
    return this.orders.legacyReconciliation(storeId, orderId, async () =>
      legacyGatewayEvidence(await this.repository.listForOrder(storeId, orderId)),
    );
  }

  reconcileLegacyAdvance(
    storeId: string,
    orderId: string,
    userId: string,
    input: ReconcileLegacyOrderAdvance,
  ): Promise<LegacyOrderReconciliation> {
    return this.transaction.runLocked(storeId, async () => {
      await this.requireLegacyReconciliationAccess(storeId, userId);
      return this.orders.legacyReconciliation(
        storeId,
        orderId,
        async () =>
          legacyGatewayEvidence(await this.repository.listForOrder(storeId, orderId, true)),
        { userId, input },
      );
    });
  }

  recheckLegacyAdvance(storeId: string, orderId: string, userId: string) {
    return this.transaction.runLocked(storeId, async () => {
      await this.requireLegacyReconciliationAccess(storeId, userId);
      const result = await this.orders.withUnresolvedLegacyAdvance(storeId, orderId, async () =>
        this.legacyChecks.schedule(
          storeId,
          await this.repository.listForOrder(storeId, orderId, true),
        ),
      );
      return result ?? { scheduledPayments: 0 };
    });
  }

  private async requireLegacyReconciliationAccess(storeId: string, userId: string) {
    const access = await this.team.accessFor(storeId, userId);
    if (
      !access ||
      !this.team.canAccess(access, 'orders', 'edit') ||
      !this.team.canRecordShopRefund(access)
    )
      throw new AppError('SHOP_REFUND_FORBIDDEN', PAYMENT_ERRORS.SHOP_REFUND_FORBIDDEN);
  }

  private async hasUnreconciledCheckout(storeId: string, orderId: string) {
    const intents = await this.repository.listForOrder(storeId, orderId);
    return intents.some((intent) => !hasNoGatewayAdvance(intent));
  }

  async void(storeId: string, orderId: string, intentId: string) {
    const voided = await this.repository.voidUnpaid(
      storeId,
      { orderId, id: intentId },
      this.clock.now(),
    );
    if (!voided)
      throw new AppError('PAYMENT_LINK_NOT_FOUND', PAYMENT_ERRORS.PAYMENT_LINK_NOT_FOUND);
  }

  // Called when a verified payment lands. The order gets the total received for it, so running
  // this twice for one payment changes nothing.
  recordPaid(storeId: string, intentId: string) {
    return this.transaction.run(storeId, async () => {
      const intent = await this.repository.find(storeId, intentId);
      if (!intent?.orderId || !orderPurposes.includes(intent.purpose)) return;
      const { orderId } = intent;
      const actor: AuditEntry['actor'] = { kind: 'system' };
      await this.orders.recordPaid(
        storeId,
        orderId,
        async () => ({
          paidPoisha: await this.repository.receivedForOrder(storeId, orderId),
          result: undefined,
        }),
        actor,
      );
    });
  }
}

function legacyGatewayEvidence(intents: Intent[]): LegacyGatewayEvidence {
  let unresolvedPayments = 0;
  let hasResolvedCheckout = false;
  let gatewayAdvancePoisha = 0;
  for (const intent of intents) {
    if (intent.isSandbox) continue;
    const netPoisha = verifiedLegacyAdvance(intent);
    if (netPoisha !== undefined) {
      hasResolvedCheckout = true;
      gatewayAdvancePoisha += netPoisha;
    } else if (!hasConfirmedZeroLegacyAdvance(intent)) {
      unresolvedPayments++;
    } else if (intent.status === 'cancelled') {
      hasResolvedCheckout = true;
    }
  }
  if (unresolvedPayments) return { status: 'waiting_for_gateway', unresolvedPayments };
  if (!hasResolvedCheckout) return { status: 'not_required' };
  return { status: 'needs_manual_evidence', gatewayAdvancePoisha };
}

function hasConfirmedZeroLegacyAdvance(intent: Intent) {
  // An active link can reach Nagad while it is still marked created.
  return (
    hasNoGatewayAdvance(intent) &&
    !intent.gatewayTransactionId &&
    intent.reservedRefundPoisha === 0 &&
    (intent.status !== 'created' || Boolean(intent.voidedAt))
  );
}

function verifiedLegacyAdvance(intent: Intent): number | undefined {
  if (!isNagadOrderPayment(intent)) return;
  if (
    !intent.gatewayTransactionId ||
    !intent.gatewayPaymentId ||
    !intent.succeededAt ||
    intent.currency !== 'BDT'
  )
    return;
  const { verifiedAmountPoisha, refundedPoisha } = intent;
  if (
    verifiedAmountPoisha !== intent.amountPoisha ||
    !verifiedAmountPoisha ||
    intent.reservedRefundPoisha
  )
    return;
  const netPoisha = verifiedAmountPoisha - refundedPoisha;
  if (verifiedOrderBalance(intent.status, netPoisha, verifiedAmountPoisha)) return netPoisha;
}

function isNagadOrderPayment(intent: Intent) {
  return (
    intent.flow === 'shop' && intent.gateway === 'nagad' && orderPurposes.includes(intent.purpose)
  );
}

function verifiedOrderBalance(status: Intent['status'], netPoisha: number, verifiedPoisha: number) {
  if (status === 'succeeded') return netPoisha === verifiedPoisha;
  if (status === 'refunded') return netPoisha === 0;
  return status === 'partially_refunded' && netPoisha > 0 && netPoisha < verifiedPoisha;
}

function hasNoGatewayAdvance(intent: Intent) {
  // Sandbox settlements have never contributed to a shop's order balance.
  if (intent.isSandbox) return true;
  if (intent.verifiedAmountPoisha !== null || intent.succeededAt || intent.refundedPoisha > 0)
    return false;
  if (intent.status === 'created') return intent.gatewayPaymentId === null;
  // Nagad's Aborted or Cancelled is terminal. Failed and expired payments can still report paid.
  return intent.gateway === 'nagad' && intent.status === 'cancelled' && !!intent.gatewayPaymentId;
}

function reusableAdvance(
  intents: Intent[],
  expected: { now: Date; amountPoisha: number; credentialId: string },
) {
  // Verification can finish before the order's accounting job updates its paid amount.
  if (
    intents.some(
      ({ status, isSandbox, verifiedAmountPoisha, refundedPoisha }) =>
        !isSandbox && (status === 'needs_review' || (verifiedAmountPoisha ?? 0) > refundedPoisha),
    )
  )
    throw new AppError('PAYMENT_LINK_NOT_FOUND', PAYMENT_ERRORS.PAYMENT_LINK_NOT_FOUND);
  const open = intents.find(
    ({ status, voidedAt, expiresAt }) =>
      (!voidedAt && expiresAt > expected.now && status === 'created') || status === 'pending',
  );
  if (open && !matchesAdvance(open, expected))
    throw new AppError('PAYMENT_LINK_NOT_FOUND', PAYMENT_ERRORS.PAYMENT_LINK_NOT_FOUND);
  return open;
}

function matchesAdvance(
  intent: Intent,
  { now, amountPoisha, credentialId }: { now: Date; amountPoisha: number; credentialId: string },
) {
  return (
    !intent.voidedAt &&
    intent.expiresAt > now &&
    Boolean(intent.shortCode) &&
    !intent.isSandbox &&
    intent.purpose === 'order_advance' &&
    intent.gateway === 'nagad' &&
    intent.amountPoisha === amountPoisha &&
    (intent.status === 'pending' || intent.credentialId === credentialId)
  );
}

function toLink(intent: Intent, canRefund = true): OrderPaymentLink {
  return {
    id: intent.id,
    gateway: intent.gateway,
    kind: intent.purpose === 'order_full' ? 'full' : 'advance',
    amountPoisha: intent.amountPoisha,
    status: intent.status,
    isVoided: intent.voidedAt !== null,
    refundablePoisha: canRefund ? refundablePoisha(intent) : 0,
    gatewayTransactionId: intent.gatewayTransactionId,
    expiresAt: intent.expiresAt.toISOString(),
    url: `${loadEnv().SHORT_LINK_BASE_URL}/pay/${intent.shortCode ?? ''}`,
  };
}

function refundablePoisha(intent: Intent) {
  if (
    intent.isSandbox ||
    intent.gateway !== 'nagad' ||
    (intent.status !== 'succeeded' && intent.status !== 'partially_refunded')
  )
    return 0;
  return (intent.verifiedAmountPoisha ?? 0) - intent.refundedPoisha - intent.reservedRefundPoisha;
}
