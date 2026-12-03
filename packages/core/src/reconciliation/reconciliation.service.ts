import { Inject, Injectable } from '@nestjs/common';

import type {
  MatchedSettlementResponse,
  ReconciliationLine,
  SettlementManualMatchInput,
  UnconfirmedSettlementResponse,
  SettlementLineActionInput,
} from '@dakly/contracts/admin-reconciliation';

import { PaymentSettlementsService } from '../payments/payment-settlements.service';
import { Clock } from '../platform/clock';
import { StoreTransaction } from '../platform/database/store-transaction';
import { DAY_MS } from '../platform/time';
import { reconciliationError } from './reconciliation.errors';
import {
  openStatuses,
  ReconciliationRepository,
  type SettlementLine,
} from './reconciliation.repository';

const QUEUE_PAGE = 200;
const REPORT_PAGE = 50;
const SETTLEMENT_GRACE_PERIOD = 3 * DAY_MS;

@Injectable()
export class ReconciliationService {
  constructor(
    @Inject(ReconciliationRepository) private readonly repository: ReconciliationRepository,
    @Inject(PaymentSettlementsService) private readonly payments: PaymentSettlementsService,
    @Inject(StoreTransaction) private readonly transaction: StoreTransaction,
    @Inject(Clock) private readonly clock: Clock,
  ) {}

  async queue(): Promise<ReconciliationLine[]> {
    return (await this.repository.openLines(QUEUE_PAGE)).map(toLine);
  }

  async matched(after?: string): Promise<MatchedSettlementResponse> {
    const rows = await this.repository.matchedLines(after, REPORT_PAGE + 1);
    return { lines: rows.slice(0, REPORT_PAGE).map(toLine), next: nextPage(rows) };
  }

  async unconfirmed(after?: string): Promise<UnconfirmedSettlementResponse> {
    const before = new Date(this.clock.now().getTime() - SETTLEMENT_GRACE_PERIOD);
    const rows = await this.repository.unconfirmedPayments(before, after, REPORT_PAGE + 1);
    return { payments: rows.slice(0, REPORT_PAGE), next: nextPage(rows) };
  }

  async refundTarget(lineId: string) {
    const line = await this.requireLine(lineId);
    if (line.status !== 'matched' || !line.paymentIntentId)
      throw reconciliationError('SETTLEMENT_LINE_NOT_MATCHED');
    return {
      storeId: await this.requireBillingStore(line.paymentIntentId),
      paymentIntentId: line.paymentIntentId,
    };
  }

  async match(input: {
    auditId: string;
    staffUserId: string;
    lineId: string;
    change: SettlementManualMatchInput;
    ip: string;
  }): Promise<ReconciliationLine> {
    const { paymentIntentId, reason } = input.change;
    const line = await this.requireLine(input.lineId);
    if (!openStatuses.some((status) => status === line.status))
      throw reconciliationError('SETTLEMENT_LINE_NOT_OPEN');

    const storeId = await this.requireBillingStore(paymentIntentId);
    const now = this.clock.now();
    const audit = { ...input, reason, match: { storeId, paymentIntentId } };
    return this.transaction.run(storeId, async () => {
      await this.repository.auditMatch(storeId, line, audit);
      if (!(await this.payments.confirmManually(storeId, paymentIntentId, line, now)))
        throw reconciliationError('SETTLEMENT_PAYMENT_NOT_MATCHABLE');
      return toLine(await this.repository.markMatched(storeId, line, audit, now));
    });
  }

  private async requireLine(lineId: string): Promise<SettlementLine> {
    const line = await this.repository.findLine(lineId);
    if (!line) throw reconciliationError('SETTLEMENT_LINE_NOT_FOUND');
    return line;
  }

  private async requireBillingStore(paymentIntentId: string): Promise<string> {
    const storeId = await this.repository.liveBillingStore(paymentIntentId);
    if (!storeId) throw reconciliationError('SETTLEMENT_PAYMENT_NOT_FOUND');
    return storeId;
  }

  async close(input: {
    auditId: string;
    staffUserId: string;
    lineId: string;
    change: SettlementLineActionInput;
    ip: string;
  }): Promise<ReconciliationLine> {
    return toLine(await this.repository.close({ ...input, now: this.clock.now() }));
  }
}

function nextPage(rows: { id: string }[]): string | null {
  return rows.length > REPORT_PAGE ? (rows[REPORT_PAGE - 1]?.id ?? null) : null;
}

function toLine(line: SettlementLine): ReconciliationLine {
  return {
    id: line.id,
    gateway: line.gateway,
    settlementDate: line.settlementDate,
    gatewayTransactionId: line.gatewayTransactionId,
    amountPoisha: line.amountPoisha,
    feePoisha: line.feePoisha,
    status: line.status,
    note: line.note,
  };
}
