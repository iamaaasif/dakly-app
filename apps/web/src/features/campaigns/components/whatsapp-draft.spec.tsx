// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { CampaignResponse } from '@dakly/contracts/campaigns';
import type { SessionContext } from '@dakly/contracts/sessions';
import {
  campaignSendableTemplate,
  type WhatsAppTemplate,
} from '@dakly/contracts/whatsapp-templates';

import { CampaignBuilder } from './campaign-builder';
import { sessionContextKey } from '@/lib/session-context';

let step = 'content';
vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  usePathname: () => '/campaigns/draft',
  useSearchParams: () => new URLSearchParams({ step }),
}));

const template = (overrides: Partial<WhatsAppTemplate>): WhatsAppTemplate => ({
  id: '0193a3c0-7b1e-7c3a-9f00-5a1b2c3d4e91',
  name: 'winter_offer',
  language: 'en',
  category: 'marketing',
  status: 'approved',
  rejectionReason: null,
  qualityRating: 'green',
  headerText: null,
  hasMediaHeader: false,
  headerFormat: null,
  body: 'Hi {{1}}, take {{2}} off today.',
  bodyExamples: ['Rahim', '20%'],
  footer: 'Reply STOP to opt out',
  buttons: [{ type: 'quick_reply', text: 'Show me' }],
  updatedAt: '2026-11-01T04:00:00Z',
  ...overrides,
});
const templates = [
  template({}),
  template({ id: 'b', name: 'order_update', category: 'utility' }),
  template({ id: 'c', name: 'pending_offer', status: 'pending' }),
  template({ id: 'd', name: 'video_offer', hasMediaHeader: true, headerFormat: 'video' }),
  template({ id: 'f', name: 'image_offer', hasMediaHeader: true, headerFormat: 'image' }),
  template({ id: 'e', name: 'poor_offer', qualityRating: 'red' }),
];

const draft: CampaignResponse = {
  id: '0193a3c0-7b1e-7c3a-9f00-5a1b2c3d4e71',
  name: 'Winter offer',
  goal: null,
  channel: 'whatsapp',
  content: { variables: [] },
  channelConnectionId: null,
  whatsappTemplateId: templates[0]!.id,
  includeSegmentIds: [],
  excludeSegmentIds: [],
  audienceAll: false,
  skipRecentBuyerDays: null,
  scheduledFor: null,
  source: null,
  status: 'draft',
  pauseReason: null,
  approval: null,
  approvalFailureCode: null,
  startedAt: null,
  finishedAt: null,
  counts: {
    recipients: 0,
    skipped: 0,
    sent: 0,
    delivered: 0,
    read: 0,
    tapped: 0,
    failed: 0,
    countedAt: null,
  },
  createdAt: '2026-11-01T04:00:00Z',
  updatedAt: '2026-11-01T04:00:00Z',
};

function show(templateId: string | null = draft.whatsappTemplateId, imageUrl?: string) {
  const patches: unknown[] = [];
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const headers = { 'x-session-context': 'verified' };
    if (init?.method === 'PATCH') {
      const change = JSON.parse(String(init.body)) as Partial<CampaignResponse>;
      patches.push(change);
      return Response.json({ ...draft, ...change }, { headers });
    }
    if (url.includes('/estimate'))
      return Response.json(
        {
          isComplete: true,
          audienceCount: 10,
          skippedByReason: {},
          recipientsCount: 10,
          smsParts: 0,
          smsCredits: 0,
          costPoisha: 0,
        },
        { headers },
      );
    // The server hands the campaign editor only the templates a campaign can send.
    if (url.includes('/campaigns/whatsapp-templates'))
      return Response.json(
        {
          items: templates.filter(
            (item) =>
              item.status === 'approved' &&
              item.category === 'marketing' &&
              item.qualityRating !== 'red' &&
              campaignSendableTemplate(item),
          ),
        },
        { headers },
      );
    return Response.json({ items: [], nextCursor: null }, { headers });
  });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(sessionContextKey, {
    user: { id: 'member', name: 'Member' },
    currentStore: { storeId: 'shop', name: 'Shop', canEditCampaigns: true },
    contextTag: 'verified',
    hasMemberships: true,
  } as unknown as SessionContext);
  render(
    <QueryClientProvider client={client}>
      <CampaignBuilder
        campaign={{
          ...draft,
          whatsappTemplateId: templateId,
          ...(imageUrl && { content: { variables: [], imageUrl } }),
        }}
      />
    </QueryClientProvider>,
  );
  return patches;
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('WhatsApp draft', () => {
  it('fills the template parts, previews the message and saves the values', async () => {
    step = 'content';
    const patches = show();
    const user = userEvent.setup();
    const [kind] = await screen.findAllByRole('combobox');
    expect((kind as HTMLSelectElement).value).toBe('first_name');
    const fallback = await screen.findByLabelText('If we have no name, say');
    await user.type(fallback, 'friend');
    await user.type(await screen.findByLabelText('Text'), '20% ');
    const preview = screen.getByRole('complementary', { name: 'Message preview' });
    expect(preview.textContent).toContain('Hi friend, take 20% off today.');
    expect(preview.textContent).toContain('Show me');
    await user.click(screen.getByRole('button', { name: 'Save draft' }));
    await waitFor(() => expect(patches).toHaveLength(1));
    expect(patches[0]).toEqual({
      content: {
        variables: [
          { kind: 'first_name', fallback: 'friend' },
          { kind: 'text', text: '20%' },
        ],
      },
    });
  });

  it('lists the templates the server says a campaign can send', async () => {
    step = 'goal';
    show();
    const select = await screen.findByLabelText('Message template');
    await waitFor(() => expect(select.querySelectorAll('option').length).toBeGreaterThan(1));
    const names = [...select.querySelectorAll('option')].map((option) => option.textContent);
    expect(names).toEqual(['Choose a template', 'winter_offer (en)', 'image_offer (en)']);
  });

  it('asks for the header image of a picture template and saves the link', async () => {
    step = 'content';
    const patches = show('f');
    const user = userEvent.setup();
    await user.type(
      await screen.findByLabelText('Header image link'),
      'https://cdn.example.com/offer.jpg',
    );
    await user.type(await screen.findByLabelText('If we have no name, say'), 'friend');
    await user.type(await screen.findByLabelText('Text'), '20%');
    await user.click(screen.getByRole('button', { name: 'Save draft' }));
    await waitFor(() => expect(patches).toHaveLength(1));
    expect(patches[0]).toMatchObject({
      content: { imageUrl: 'https://cdn.example.com/offer.jpg' },
    });
  });

  it('drops the header image when the owner picks a template without one', async () => {
    step = 'goal';
    const patches = show('f', 'https://cdn.example.com/offer.jpg');
    const user = userEvent.setup();
    const select = await screen.findByLabelText('Message template');
    await waitFor(() => expect(select.querySelectorAll('option').length).toBeGreaterThan(1));
    await user.selectOptions(select, 'winter_offer (en)');
    await user.click(screen.getByRole('button', { name: 'Save draft' }));
    await waitFor(() => expect(patches).toHaveLength(1));
    expect(patches[0]).not.toHaveProperty('content.imageUrl');
  });
});
