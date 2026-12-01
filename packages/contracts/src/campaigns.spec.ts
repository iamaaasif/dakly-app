import { describe, expect, it } from 'vitest';

import {
  campaignListQuerySchema,
  changeCampaignSchema,
  createCampaignSchema,
  whatsappCampaignContentSchema,
} from './campaigns';

describe('campaign draft schemas', () => {
  it('accepts only SMS until Messenger content arrives', () => {
    expect(createCampaignSchema.safeParse({ name: 'ঈদ', channel: 'messenger' }).success).toBe(
      false,
    );
    expect(createCampaignSchema.parse({ name: 'ঈদ', channel: 'sms' })).toMatchObject({
      content: { text: '' },
      scheduledFor: null,
    });
  });

  it('leaves out of a change every field not sent, so a save never resets one', () => {
    expect(changeCampaignSchema.parse({ name: 'শীতের অফার' })).toEqual({ name: 'শীতের অফার' });
    expect(changeCampaignSchema.safeParse({}).success).toBe(false);
  });

  it('refuses the same segment twice', () => {
    const id = '0195f8a2-5b1e-7c3d-9e4f-1a2b3c4d5e6f';
    expect(changeCampaignSchema.safeParse({ includeSegmentIds: [id, id] }).success).toBe(false);
  });
});

describe('campaign list query', () => {
  it('accepts bounded filters with the default page size', () => {
    expect(
      campaignListQuerySchema.parse({
        search: ' ঈদের অফার ',
        status: 'scheduled',
        channel: 'sms',
        createdFrom: '2026-11-01',
        createdThrough: '2026-11-30',
      }),
    ).toEqual({
      search: 'ঈদের অফার',
      status: 'scheduled',
      channel: 'sms',
      createdFrom: '2026-11-01',
      createdThrough: '2026-11-30',
      limit: 50,
    });
  });

  it.each([
    { search: ' '.repeat(3) },
    { search: 'x'.repeat(101) },
    { search: 'before\u0000after' },
    { status: 'unknown' },
    { channel: 'email' },
    { createdThrough: '2026-02-30' },
    { createdFrom: '0000-01-01' },
    { createdThrough: '2026-11-20T00:00:00Z' },
    { createdFrom: '2026-11-20', createdThrough: '2026-11-19' },
  ])('rejects an invalid filter %o', (query) => {
    expect(campaignListQuerySchema.safeParse(query).success).toBe(false);
  });

  it('accepts a same-day creation date range', () => {
    expect(
      campaignListQuerySchema.safeParse({
        createdFrom: '2026-11-20',
        createdThrough: '2026-11-20',
      }).success,
    ).toBe(true);
  });
});

describe('WhatsApp campaign drafts', () => {
  it('starts without a template and with no variables', () => {
    const draft = createCampaignSchema.parse({ name: 'Eid', channel: 'whatsapp' });
    expect(draft).toMatchObject({
      whatsappTemplateId: null,
      content: { variables: [] },
    });
  });

  it('takes a first name with a fallback or fixed text for each variable', () => {
    const content = {
      variables: [
        { kind: 'first_name', fallback: 'আপু' },
        { kind: 'text', text: 'ঈদ অফার' },
      ],
    };
    expect(whatsappCampaignContentSchema.safeParse(content).success).toBe(true);
    expect(
      whatsappCampaignContentSchema.safeParse({ variables: [{ kind: 'text', text: '' }] }).success,
    ).toBe(false);
  });
});
