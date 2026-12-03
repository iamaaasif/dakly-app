import { randomUUID } from 'node:crypto';

import { Inject, Injectable } from '@nestjs/common';
import { z } from 'zod';

import {
  subscriptionVatBasisPoints,
  type billingCycles,
  type InvoiceListQuery,
  type InvoiceBillTo,
  type InvoiceDetail,
  type InvoiceLine,
  type InvoiceListResponse,
  type InvoiceSummary,
  type invoicePurchaseKinds,
} from '@dakly/contracts/billing';
import type { paymentGateways } from '@dakly/contracts/payments';

import { Clock } from '../platform/clock';
import { financialYearOf, invoiceNumber } from './financial-year';
import { invoicePaymentMethod } from './invoice-payment-method';
import { invoiceError } from './invoices.errors';
import { InvoicesRepository } from './invoices.repository';

type Row = Awaited<ReturnType<InvoicesRepository['list']>>[number];
type IssuedInvoice = NonNullable<Awaited<ReturnType<InvoicesRepository['find']>>>;

const linesSchema = z.array(z.strictObject({ name: z.string(), amountPoisha: z.number() }));

@Injectable()
export class InvoicesService {
  constructor(
    @Inject(InvoicesRepository) private readonly repository: InvoicesRepository,
    @Inject(Clock) private readonly clock: Clock,
  ) {}

  // Called inside the store transaction that applies the payment, so the invoice and the new
  // period either both exist or neither does. VAT is added on top of the plan price.
  async issuePaidSubscriptionInvoice(
    storeId: string,
    input: {
      planId: string;
      billingCycle: (typeof billingCycles)[number];
      periodStart: Date;
      periodEnd: Date;
      subtotalPoisha: number;
      vatPoisha: number;
      paymentGateway: (typeof paymentGateways)[number];
    },
  ): Promise<string> {
    const planName = await this.repository.planName(storeId, input.planId);
    const period = `${input.periodStart.toISOString().slice(0, 10)} to ${input.periodEnd.toISOString().slice(0, 10)}`;
    return this.issuePaid(storeId, {
      name: `${planName} plan, ${input.billingCycle} (${period})`,
      subtotalPoisha: input.subtotalPoisha,
      vatPoisha: input.vatPoisha,
      vatRateBasisPoints: subscriptionVatBasisPoints,
      purchaseKind: 'subscription',
      paymentGateway: input.paymentGateway,
      periodStart: input.periodStart,
      periodEnd: input.periodEnd,
    });
  }

  // The receipt for an AI credit top-up, issued in the same transaction as the credit grant.
  // The rate and VAT come from the stored quote.
  issuePaidAiTopUpInvoice(
    storeId: string,
    input: {
      credits: number;
      subtotalPoisha: number;
      vatPoisha: number;
      vatRateBasisPoints: number;
      paymentGateway: (typeof paymentGateways)[number];
    },
  ): Promise<string> {
    return this.issuePaid(storeId, {
      name: `AI credits, ${input.credits.toLocaleString('en')} credits`,
      subtotalPoisha: input.subtotalPoisha,
      vatPoisha: input.vatPoisha,
      vatRateBasisPoints: input.vatRateBasisPoints,
      purchaseKind: 'ai_top_up',
      paymentGateway: input.paymentGateway,
      periodStart: null,
      periodEnd: null,
    });
  }

  // A correction of an issued invoice: the same lines and amounts under a new number, pointing at
  // the original. Issued in the transaction that records the refund.
  async issueCreditNote(storeId: string, creditedInvoiceId: string): Promise<string> {
    const original = await this.repository.find(storeId, creditedInvoiceId);
    if (!original) throw invoiceError('INVOICE_NOT_FOUND');
    const id = randomUUID();
    await this.insertCreditNote(storeId, original, {
      id,
      lines: linesSchema
        .parse(original.lines)
        .map((line) => ({ ...line, name: `Refund of ${line.name}` })),
      subtotalPoisha: original.subtotalPoisha,
      vatPoisha: original.vatPoisha,
    });
    return id;
  }

  // The recorded refund and its note share the refund ID for retries. The payment lock
  // serializes partial refunds before their credits and VAT are split.
  async issueSubscriptionRefundNote(
    storeId: string,
    refund: { refundId: string; invoiceId: string; amountPoisha: number; refundedPoisha: number },
  ): Promise<void> {
    if (await this.repository.find(storeId, refund.refundId)) return;
    const original = await this.repository.find(storeId, refund.invoiceId);
    if (!original) throw invoiceError('INVOICE_NOT_FOUND');
    const before = Math.min(original.totalPoisha, refund.refundedPoisha - refund.amountPoisha);
    const after = Math.min(original.totalPoisha, refund.refundedPoisha);
    const totalPoisha = after - before;
    if (totalPoisha <= 0) return;
    const vatPoisha = creditedVat(original, after) - creditedVat(original, before);
    const subtotalPoisha = totalPoisha - vatPoisha;
    await this.insertCreditNote(storeId, original, {
      id: refund.refundId,
      lines: [{ name: `Refund of invoice ${original.number}`, amountPoisha: subtotalPoisha }],
      subtotalPoisha,
      vatPoisha,
    });
  }

  private async insertCreditNote(
    storeId: string,
    original: IssuedInvoice,
    credit: { id: string; lines: InvoiceLine[]; subtotalPoisha: number; vatPoisha: number },
  ) {
    const now = this.clock.now();
    const financialYear = financialYearOf(now);
    const sequence = await this.repository.nextSequence(storeId, financialYear);
    await this.repository.insert(storeId, {
      ...credit,
      number: invoiceNumber(financialYear, sequence),
      financialYear,
      kind: 'credit_note',
      creditedInvoiceId: original.id,
      billTo: original.billTo as InvoiceBillTo,
      vatRateBasisPoints: original.vatRateBasisPoints,
      totalPoisha: credit.subtotalPoisha + credit.vatPoisha,
      status: 'paid',
      issuedAt: now,
      paidAt: now,
      periodStart: original.periodStart,
      periodEnd: original.periodEnd,
      paymentMethod: original.paymentMethod,
      paymentReference: original.paymentReference,
      purchaseKind: original.purchaseKind,
    });
  }

  private async issuePaid(
    storeId: string,
    input: {
      name: string;
      subtotalPoisha: number;
      vatPoisha: number;
      vatRateBasisPoints: number;
      purchaseKind: (typeof invoicePurchaseKinds)[number];
      paymentGateway: (typeof paymentGateways)[number];
      periodStart: Date | null;
      periodEnd: Date | null;
    },
  ): Promise<string> {
    const now = this.clock.now();
    const financialYear = financialYearOf(now);
    const sequence = await this.repository.nextSequence(storeId, financialYear);
    const billTo: InvoiceBillTo = await this.repository.billTo(storeId);
    const lines: InvoiceLine[] = [{ name: input.name, amountPoisha: input.subtotalPoisha }];
    const id = randomUUID();
    await this.repository.insert(storeId, {
      id,
      number: invoiceNumber(financialYear, sequence),
      financialYear,
      lines,
      billTo,
      subtotalPoisha: input.subtotalPoisha,
      vatRateBasisPoints: input.vatRateBasisPoints,
      vatPoisha: input.vatPoisha,
      totalPoisha: input.subtotalPoisha + input.vatPoisha,
      status: 'paid',
      issuedAt: now,
      paidAt: now,
      periodStart: input.periodStart,
      periodEnd: input.periodEnd,
      paymentMethod: invoicePaymentMethod(input.paymentGateway),
      // Gateways do not return the payer number yet, so there is nothing to mask and show.
      paymentReference: null,
      purchaseKind: input.purchaseKind,
    });
    return id;
  }

  async list(storeId: string, query: InvoiceListQuery): Promise<InvoiceListResponse> {
    const rows = await this.repository.list(storeId, query);
    const page = rows.slice(0, query.limit);
    return {
      invoices: page.map(toSummary),
      nextCursor: rows.length > query.limit ? page.at(-1)!.id : null,
    };
  }

  async detail(storeId: string, id: string): Promise<InvoiceDetail> {
    const row = await this.repository.find(storeId, id);
    if (!row) throw invoiceError('INVOICE_NOT_FOUND');
    return {
      ...toSummary(row),
      lines: linesSchema.parse(row.lines),
      billTo: row.billTo as InvoiceBillTo,
      vatRateBasisPoints: row.vatRateBasisPoints,
    };
  }
}

function toSummary(row: Row): InvoiceSummary {
  return {
    id: row.id,
    number: row.number,
    kind: row.kind,
    status: row.status,
    issuedAt: row.issuedAt.toISOString(),
    paidAt: row.paidAt?.toISOString() ?? null,
    description: linesSchema.parse(row.lines)[0]?.name ?? '',
    subtotalPoisha: row.subtotalPoisha,
    vatPoisha: row.vatPoisha,
    totalPoisha: row.totalPoisha,
    periodStart: row.periodStart?.toISOString() ?? null,
    periodEnd: row.periodEnd?.toISOString() ?? null,
    paymentMethod: row.paymentMethod,
    paymentReference: row.paymentReference,
    purchaseKind: row.purchaseKind,
  };
}

function creditedVat(original: IssuedInvoice, amountPoisha: number): number {
  // Round the cumulative VAT so the last partial refund credits the original VAT exactly.
  const gross = BigInt(original.totalPoisha);
  return Number((BigInt(amountPoisha) * BigInt(original.vatPoisha) + gross / 2n) / gross);
}
