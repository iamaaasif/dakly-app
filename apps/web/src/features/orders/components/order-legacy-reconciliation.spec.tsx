// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { LegacyOrderReconciliation } from '@dakly/contracts/payments';

import { OrderLegacyReconciliation } from './order-legacy-reconciliation';

const { context, query, mutate, recheck } = vi.hoisted(() => ({
  context: { currentStore: { canRecordShopRefund: true } },
  query: {
    data: undefined as LegacyOrderReconciliation | undefined,
    isError: false,
    refetch: vi.fn(),
  },
  mutate: vi.fn(),
  recheck: vi.fn(),
}));

vi.mock('@/lib/session-context', () => ({ useSessionContext: () => ({ data: context }) }));
vi.mock('../api/order-legacy-reconciliation', () => ({
  useLegacyOrderReconciliation: () => query,
  useReconcileLegacyOrderAdvance: () => ({ mutate, isPending: false }),
  useRequestLegacyNagadCheck: () => ({ mutate: recheck, isPending: false }),
}));
vi.mock('@dakly/ui/dialog', () => ({
  Dialog: ({ title, children }: { title: string; children: ReactNode }) => (
    <div role="dialog" aria-label={title}>
      {children}
    </div>
  ),
}));

afterEach(() => {
  cleanup();
  context.currentStore.canRecordShopRefund = true;
  query.refetch.mockClear();
  mutate.mockClear();
  recheck.mockClear();
});

describe('OrderLegacyReconciliation', () => {
  it('offers a new check while the gateway is unresolved', async () => {
    query.data = { status: 'waiting_for_gateway', unresolvedPayments: 1 };
    render(<OrderLegacyReconciliation orderId="order-1" />);
    expect(screen.getByText('Waiting for Nagad verification')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Review advance' })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Request Nagad check' }));
    expect(recheck).toHaveBeenCalledOnce();
  });

  it('keeps the verified Nagad amount read only and submits an explicit zero with its reference', async () => {
    query.data = { status: 'needs_manual_evidence', gatewayAdvancePoisha: 6000 };
    render(<OrderLegacyReconciliation orderId="order-1" />);
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Review advance' }));
    expect(screen.getByText('Verified Nagad advance')).toBeTruthy();
    await user.type(screen.getByLabelText('Original manual advance in taka'), '0');
    await user.type(screen.getByLabelText('Original record reference'), 'RECEIPT-52');
    await user.click(screen.getByRole('button', { name: 'Save advance breakdown' }));
    expect(mutate).toHaveBeenCalledWith({
      manualAdvancePaidPoisha: 0,
      evidenceReference: 'RECEIPT-52',
    });
  });

  it.each([
    ['Bangla', '৩০.২৫', 'রসিদ-৫২'],
    ['Banglish', '30.25', 'roshid-52'],
    ['mixed digits', '৩0.2৫', 'REC-৫2'],
  ])(
    'converts %s exactly and preserves the original record reference',
    async (_case, amount, reference) => {
      query.data = { status: 'needs_manual_evidence', gatewayAdvancePoisha: 6000 };
      render(<OrderLegacyReconciliation orderId="order-1" />);
      const user = userEvent.setup();
      await user.click(screen.getByRole('button', { name: 'Review advance' }));
      await user.type(screen.getByLabelText('Original manual advance in taka'), amount);
      await user.type(screen.getByLabelText('Original record reference'), reference);
      await user.click(screen.getByRole('button', { name: 'Save advance breakdown' }));
      expect(mutate).toHaveBeenCalledWith({
        manualAdvancePaidPoisha: 3025,
        evidenceReference: reference,
      });
    },
  );

  it.each(['৩০,২৫', '৩০.২৫৫', '৩e১'])(
    'rejects an amount that could be misread as %s',
    async (amount) => {
      query.data = { status: 'needs_manual_evidence', gatewayAdvancePoisha: 6000 };
      render(<OrderLegacyReconciliation orderId="order-1" />);
      const user = userEvent.setup();
      await user.click(screen.getByRole('button', { name: 'Review advance' }));
      await user.type(screen.getByLabelText('Original manual advance in taka'), amount);
      await user.type(screen.getByLabelText('Original record reference'), 'RECEIPT-52');
      await user.click(screen.getByRole('button', { name: 'Save advance breakdown' }));
      expect(screen.getByText('Enter Taka with at most two decimal places')).toBeTruthy();
      expect(mutate).not.toHaveBeenCalled();
    },
  );

  it('hides reconciliation controls without the shop refund capability', () => {
    context.currentStore.canRecordShopRefund = false;
    query.data = { status: 'needs_manual_evidence', gatewayAdvancePoisha: 6000 };
    render(<OrderLegacyReconciliation orderId="order-1" />);
    expect(screen.queryByRole('button', { name: 'Review advance' })).toBeNull();
  });
});
