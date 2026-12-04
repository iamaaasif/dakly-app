// @vitest-environment jsdom
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { OrderDetail } from '@dakly/contracts/orders';

import { OrderRefunds } from './order-refunds';

const fixture = vi.hoisted(() => ({ allowed: true, remaining: 600_000, record: vi.fn() }));

vi.mock('@/lib/session-context', () => ({
  useSessionContext: () => ({ data: { currentStore: { canRecordShopRefund: fixture.allowed } } }),
}));

vi.mock('../api/order-refunds', () => ({
  useOrderPaymentLinks: () => ({
    data: [
      {
        id: 'payment',
        gatewayTransactionId: 'fake-nagad-transaction',
        amountPoisha: 600_000,
        refundablePoisha: fixture.remaining,
      },
    ],
  }),
  useRecordOrderRefund: () => ({ mutate: fixture.record, isPending: false }),
}));

vi.mock('@dakly/ui/dialog', () => ({
  Dialog: ({ title, children }: { title: string; children: ReactNode }) => (
    <div role="dialog" aria-label={title}>
      {children}
    </div>
  ),
}));

const order = { id: 'order', paymentStatus: 'advance_paid' } as OrderDetail;

beforeEach(() => {
  fixture.allowed = true;
  fixture.remaining = 600_000;
  fixture.record.mockReset();
});
afterEach(cleanup);

describe('OrderRefunds', () => {
  it.each(['unauthorised', 'fully refunded'])(
    'hides the refund action for %s payments',
    (state) => {
      if (state === 'unauthorised') fixture.allowed = false;
      else fixture.remaining = 0;
      render(<OrderRefunds order={order} />);
      expect(screen.queryByRole('button', { name: 'Record refund' })).toBeNull();
    },
  );

  it('requires the owner code above the limit and submits the refund amount in poisha', async () => {
    const user = userEvent.setup();
    render(<OrderRefunds order={order} />);
    await user.click(screen.getByRole('button', { name: 'Record refund' }));
    const form = within(screen.getByRole('dialog'));
    await user.type(form.getByLabelText('Refund amount in taka'), '5500.25');
    await user.type(form.getByLabelText('Nagad refund reference'), 'fake-refund-reference');
    await user.type(form.getByLabelText('Reason'), 'Customer returned the order');
    await user.click(form.getByRole('button', { name: 'Record refund' }));
    await waitFor(() => expect(form.getByRole('alert').textContent).toMatch(/authenticator code/));
    expect(fixture.record).not.toHaveBeenCalled();

    await user.type(form.getByLabelText(/authenticator code/), '123456');
    await user.click(form.getByRole('button', { name: 'Record refund' }));
    await waitFor(() =>
      expect(fixture.record).toHaveBeenCalledWith({
        amountPoisha: 550_025,
        reason: 'Customer returned the order',
        gatewayReference: 'fake-refund-reference',
        code: '123456',
        idempotencyKey: expect.any(String),
      }),
    );
  });
});
