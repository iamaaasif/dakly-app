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
} from '@dakly/contracts/billing';
import type { paymentGateways } from '@dakly/contracts/payments';

import { Clock } from '../platform/clock';
import { financialYearOf, invoiceNumber } from './financial-year';
import { invoicePaymentMethod } from './invoice-payment-method';
import { invoiceError } from './invoices.errors';
import { InvoicesRepository } from './invoices.repository';

type Row = Awaited<ReturnType<InvoicesRepository['list']>>[number];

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
  ): Promise<void> {
    const now = this.clock.now();
    const financialYear = financialYearOf(now);
    const sequence = await this.repository.nextSequence(storeId, financialYear);
    const billTo: InvoiceBillTo = await this.repository.billTo(storeId);
    const planName = await this.repository.planName(storeId, input.planId);
    const period = `${input.periodStart.toISOString().slice(0, 10)} to ${input.periodEnd.toISOString().slice(0, 10)}`;
    const lines: InvoiceLine[] = [
      {
        name: `${planName} plan, ${input.billingCycle} (${period})`,
        amountPoisha: input.subtotalPoisha,
      },
    ];
    await this.repository.insert(storeId, {
      id: randomUUID(),
      number: invoiceNumber(financialYear, sequence),
      financialYear,
      lines,
      billTo,
      subtotalPoisha: input.subtotalPoisha,
      vatRateBasisPoints: subscriptionVatBasisPoints,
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
      purchaseKind: 'subscription',
    });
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
