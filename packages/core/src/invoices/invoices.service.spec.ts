import { describe, expect, it } from 'vitest';

import type { Clock } from '../platform/clock';
import type { InvoicesRepository } from './invoices.repository';
import { InvoicesService } from './invoices.service';

function row(id: string, minutesAgo: number, extra: object = {}) {
  return {
    id,
    number: `DK-${id}`,
    kind: 'invoice',
    status: 'paid',
    issuedAt: new Date(Date.UTC(2026, 10, 30) - minutesAgo * 60_000),
    paidAt: null,
    lines: [{ name: 'Growth plan, monthly', amountPoisha: 100 }],
    subtotalPoisha: 100,
    vatPoisha: 15,
    totalPoisha: 115,
    periodStart: null,
    periodEnd: null,
    paymentMethod: null,
    paymentReference: null,
    purchaseKind: null,
    ...extra,
  };
}

function service(rows: ReturnType<typeof row>[]) {
  const repository = {
    list: async (_storeId: string, { limit }: { limit: number }) => rows.slice(0, limit + 1),
  } as unknown as InvoicesRepository;
  return new InvoicesService(repository, { now: () => new Date() } as Clock);
}

describe('InvoicesService.list', () => {
  it('returns one page and the cursor of its last invoice when more exist', async () => {
    const rows = ['a', 'b', 'c', 'd', 'e'].map((id, index) => row(id, index));
    const page = await service(rows).list('store-id', { limit: 4 });
    expect(page.invoices.map(({ id }) => id)).toEqual(['a', 'b', 'c', 'd']);
    expect(page.nextCursor).toBe('d');
  });

  it('has no cursor on the last page', async () => {
    const page = await service([row('a', 0), row('b', 1)]).list('store-id', { limit: 4 });
    expect(page.invoices).toHaveLength(2);
    expect(page.nextCursor).toBeNull();
  });

  it('reports the period, method and kind, and null for an older invoice', async () => {
    const issued = row('a', 0, {
      periodStart: new Date('2026-11-01T00:00:00Z'),
      periodEnd: new Date('2026-12-01T00:00:00Z'),
      paymentMethod: 'bkash',
      purchaseKind: 'subscription',
    });
    const { invoices } = await service([issued, row('b', 1)]).list('store-id', { limit: 4 });
    expect(invoices[0]).toMatchObject({
      periodStart: '2026-11-01T00:00:00.000Z',
      periodEnd: '2026-12-01T00:00:00.000Z',
      paymentMethod: 'bkash',
      paymentReference: null,
      purchaseKind: 'subscription',
    });
    expect(invoices[1]).toMatchObject({
      periodStart: null,
      paymentMethod: null,
      purchaseKind: null,
    });
  });
});

describe('InvoicesService.issueSubscriptionRefundNote', () => {
  it('numbers partial refunds once and credits the original VAT to the poisha', async () => {
    const original = row('original', 0, {
      vatRateBasisPoints: 1500,
      purchaseKind: 'subscription',
      paymentMethod: 'nagad',
      billTo: { legalName: 'Shop' },
    });
    const inserted: object[] = [];
    const invoices = new Map<string, object>([[original.id, original]]);
    const repository = {
      find: async (_storeId: string, id: string) => invoices.get(id),
      nextSequence: async () => inserted.length + 1,
      insert: async (_storeId: string, invoice: { id: string }) => {
        inserted.push(invoice);
        invoices.set(invoice.id, invoice);
      },
    } as unknown as InvoicesRepository;
    const service = new InvoicesService(repository, {
      now: () => new Date('2026-06-30T18:00:00Z'),
    } as Clock);
    const first = {
      refundId: 'first',
      invoiceId: original.id,
      amountPoisha: 50,
      refundedPoisha: 50,
    };
    await service.issueSubscriptionRefundNote('shop', first);
    await service.issueSubscriptionRefundNote('shop', first);
    await service.issueSubscriptionRefundNote('shop', {
      ...first,
      refundId: 'second',
      amountPoisha: 65,
      refundedPoisha: 115,
    });
    expect(inserted).toEqual([
      expect.objectContaining({
        id: 'first',
        number: 'DK-2026-27-000001',
        creditedInvoiceId: 'original',
        purchaseKind: 'subscription',
        subtotalPoisha: 43,
        vatPoisha: 7,
        totalPoisha: 50,
        paymentMethod: 'nagad',
      }),
      expect.objectContaining({
        id: 'second',
        number: 'DK-2026-27-000002',
        subtotalPoisha: 57,
        vatPoisha: 8,
        totalPoisha: 65,
      }),
    ]);
  });
});
