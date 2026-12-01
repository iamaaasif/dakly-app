// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import type { CampaignResultsResponse } from '@dakly/contracts/campaigns';

import { CampaignFailures } from './campaign-failures';

afterEach(cleanup);

const results = (
  failureReasons: CampaignResultsResponse['failureReasons'],
  smsFallbackCount = 0,
): CampaignResultsResponse => ({
  costPoisha: '0',
  returnPerTaka: null,
  attributionWindowDays: 7,
  resultsFinalAt: null,
  failureReasons,
  smsFallbackCount,
  optedOutCount: 0,
});

describe('CampaignFailures', () => {
  it('says in plain words why WhatsApp messages failed and offers SMS', () => {
    render(
      <CampaignFailures
        results={results(
          [
            { code: 'meta_user_limit', count: 4 },
            { code: 'recipient_opted_out', count: 2 },
            { code: 'whatsapp_131000', count: 1 },
          ],
          3,
        )}
      />,
    );
    expect(
      screen.getByText('Meta limits marketing messages to this customer for now'),
    ).toBeTruthy();
    expect(screen.getByText('The customer stopped marketing messages on WhatsApp')).toBeTruthy();
    expect(screen.getByText('WhatsApp could not deliver it (Meta code 131000)')).toBeTruthy();
    expect(screen.getByText(/3 of them agreed to SMS/)).toBeTruthy();
  });

  it('shows nothing when no message failed', () => {
    const { container } = render(<CampaignFailures results={results([])} />);
    expect(container.textContent).toBe('');
  });
});
