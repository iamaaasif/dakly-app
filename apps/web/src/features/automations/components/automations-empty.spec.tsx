// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { AutomationsEmpty } from './automations-empty';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock('../api/automation-actions', () => ({
  useCreateAutomation: () => ({ isPending: false, mutate: vi.fn() }),
}));

afterEach(cleanup);

describe('AutomationsEmpty', () => {
  it('shows the channel each starter needs and links to Integrations for a shop manager', () => {
    render(
      <AutomationsEmpty
        store={{ canEditAutomations: true, canViewStoreSettings: true, canEditStoreSettings: true }}
      />,
    );

    const starters = [
      ['Comment to DM: price on request', 'Needs a connected Facebook Page or Instagram account.'],
      ['Price question in chat', 'Needs a connected Messenger or Instagram inbox.'],
      ['Order intent follow-up', 'Needs a connected Messenger or Instagram inbox.'],
    ] as const;
    for (const [name, prerequisite] of starters) {
      const card = within(screen.getByRole('heading', { name }).closest('article')!);
      expect(card.getByText(prerequisite)).toBeTruthy();
      expect(card.getByRole('button', { name: /^Use workflow/ })).toBeTruthy();
    }

    expect(screen.getByRole('link', { name: 'Manage connections' }).getAttribute('href')).toBe(
      '/integrations',
    );
  });

  it('keeps starter drafts available for workflow editors without channel settings access', () => {
    render(
      <AutomationsEmpty
        store={{
          canEditAutomations: true,
          canViewStoreSettings: true,
          canEditStoreSettings: false,
        }}
      />,
    );

    expect(screen.getAllByRole('button', { name: /Use workflow/ })).toHaveLength(3);
    expect(screen.queryByRole('link', { name: 'Manage connections' })).toBeNull();
  });
});
