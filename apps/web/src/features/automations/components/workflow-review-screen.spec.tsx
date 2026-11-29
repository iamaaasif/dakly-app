// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { WorkflowReviewScreen } from './workflow-review-screen';

const mutate = vi.fn();
const toast = vi.fn();
const held = {
  total: 2,
  items: [
    {
      runId: 'run-1',
      contactId: 'c1',
      contactName: 'রিনা',
      stepKey: 'offer',
      heldAt: new Date().toISOString(),
      text: 'নতুন শাড়ি এসেছে',
    },
    {
      runId: 'run-2',
      contactId: 'c2',
      contactName: null,
      stepKey: 'offer',
      heldAt: new Date().toISOString(),
      text: 'নতুন শাড়ি এসেছে',
    },
  ],
};
let reviewData: typeof held | { total: 0; items: [] } = held;

vi.mock('../api/automation-review', () => ({
  useReviewList: () => ({ data: reviewData, isError: false, refetch: vi.fn() }),
  useReviewAction: () => ({ mutate, isPending: false }),
}));
vi.mock('../api/automations', () => ({ useAutomation: () => ({ data: { name: 'Welcome' } }) }));
vi.mock('@/lib/session-context', () => ({
  useSessionContext: () => ({ data: { currentStore: { canEditAutomations: true } } }),
}));
vi.mock('@dakly/ui/toast', () => ({ useToast: () => toast }));

beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) {
    this.removeAttribute('open');
  };
});

afterEach(() => {
  cleanup();
  mutate.mockClear();
  toast.mockClear();
  reviewData = held;
});

describe('WorkflowReviewScreen', () => {
  it('sends every held message when none is selected', async () => {
    render(<WorkflowReviewScreen id="a1" />);

    expect(screen.getAllByText('নতুন শাড়ি এসেছে', { selector: 'td' })).toHaveLength(2);
    await userEvent.click(screen.getByRole('button', { name: 'Send all 2' }));
    expect(mutate).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Send' }));

    expect(mutate.mock.calls[0]?.[0]).toEqual({ action: 'send', runIds: undefined });
  });

  it('cancels only the selected people', async () => {
    render(<WorkflowReviewScreen id="a1" />);

    await userEvent.click(screen.getByRole('checkbox', { name: 'Select রিনা' }));
    await userEvent.click(screen.getByRole('button', { name: 'Cancel 1 selected' }));
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));

    expect(mutate.mock.calls[0]?.[0]).toEqual({ action: 'cancel', runIds: ['run-1'] });
  });

  it('says how many held messages the dialog covers that the list does not show', async () => {
    reviewData = { ...held, total: 340 };
    render(<WorkflowReviewScreen id="a1" />);

    await userEvent.click(screen.getByRole('button', { name: 'Send all 340' }));

    expect(screen.getByText('Send 340 messages?')).toBeTruthy();
    expect(screen.getByText(/This includes 338 not shown here/)).toBeTruthy();
  });

  it('shows the server message when the approval rule refuses', async () => {
    mutate.mockImplementation((_input, options) =>
      options.onError(new Error('Only an owner or admin can send held messages')),
    );
    render(<WorkflowReviewScreen id="a1" />);

    await userEvent.click(screen.getByRole('button', { name: 'Send all 2' }));
    await userEvent.click(screen.getByRole('button', { name: 'Send' }));

    expect(toast).toHaveBeenCalledWith('Only an owner or admin can send held messages');
    mutate.mockReset();
  });

  it('says so when nothing is held', () => {
    reviewData = { total: 0, items: [] };
    render(<WorkflowReviewScreen id="a1" />);

    expect(screen.getByText('Nothing to review')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Send all/ })).toBeNull();
  });
});
