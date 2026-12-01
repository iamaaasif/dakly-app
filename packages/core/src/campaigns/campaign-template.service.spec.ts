import { describe, expect, it } from 'vitest';

import type { WhatsAppTemplatesService } from '../whatsapp-templates/whatsapp-templates.service';
import { CampaignTemplateService, templatePauseReason } from './campaign-template.service';

const CONNECTION_ID = 'a3d1e0a6-61b7-4f3a-9d6c-0d8b5a2f7c11';
const TEMPLATE_ID = '5b1a2f7c-3c0e-4d1c-8a37-52a0c59a7e90';

type Template = Awaited<ReturnType<WhatsAppTemplatesService['forCampaign']>>;

function serviceWith(template: Partial<Template> | null) {
  const templates = {
    forCampaign: () => {
      if (!template) throw new Error('not found');
      return Promise.resolve({
        id: TEMPLATE_ID,
        connectionId: CONNECTION_ID,
        status: 'approved',
        category: 'marketing',
        qualityRating: 'green',
        hasMediaHeader: false,
        headerFormat: null,
        headerText: null,
        buttons: [],
        variableCount: 2,
        ...template,
      } as Template);
    },
  } as unknown as WhatsAppTemplatesService;
  return new CampaignTemplateService(templates);
}

const variables = [
  { kind: 'first_name', fallback: 'আপু' },
  { kind: 'text', text: 'ঈদ অফার' },
] as const;
const campaign = {
  whatsappTemplateId: TEMPLATE_ID,
  channelConnectionId: CONNECTION_ID,
  content: { variables: [...variables] },
};

describe('CampaignTemplateService.assertSendable', () => {
  it('accepts an approved marketing template with every variable filled', async () => {
    await expect(serviceWith({}).assertSendable('store', campaign)).resolves.toBeTruthy();
  });

  it('asks for a template when the draft has none', async () => {
    await expect(
      serviceWith({}).assertSendable('store', { ...campaign, whatsappTemplateId: null }),
    ).rejects.toMatchObject({ code: 'CAMPAIGN_TEMPLATE_REQUIRED' });
  });

  it.each([
    { status: 'pending' },
    { status: 'rejected' },
    { status: 'paused' },
    { category: 'utility' },
    { qualityRating: 'red' },
  ] as const)('refuses a template that is %o', async (template) => {
    await expect(serviceWith(template).assertSendable('store', campaign)).rejects.toMatchObject({
      code: 'CAMPAIGN_TEMPLATE_NOT_SENDABLE',
    });
  });

  it('refuses a template on another number', async () => {
    await expect(
      serviceWith({ connectionId: 'b4e2f1b7-72c8-4a4b-8e7d-1e9c6b3a8d22' }).assertSendable(
        'store',
        campaign,
      ),
    ).rejects.toMatchObject({ code: 'CAMPAIGN_TEMPLATE_NOT_SENDABLE' });
  });

  it('refuses a template with a video or document header', async () => {
    await expect(
      serviceWith({ hasMediaHeader: true, headerFormat: 'video' }).assertSendable(
        'store',
        campaign,
      ),
    ).rejects.toMatchObject({ code: 'CAMPAIGN_TEMPLATE_HEADER_UNSUPPORTED' });
  });

  it('asks for the image of a template with a picture header', async () => {
    const imageTemplate = { hasMediaHeader: true, headerFormat: 'image' } as const;
    await expect(
      serviceWith(imageTemplate).assertSendable('store', campaign),
    ).rejects.toMatchObject({
      code: 'CAMPAIGN_TEMPLATE_IMAGE_REQUIRED',
    });
    await expect(
      serviceWith(imageTemplate).assertSendable('store', {
        ...campaign,
        content: { ...campaign.content, imageUrl: 'https://cdn.example.com/offer.jpg' },
      }),
    ).resolves.toBeDefined();
  });

  it('refuses a template whose body numbers its variables with a gap', async () => {
    await expect(
      serviceWith({ variableCount: 'invalid' }).assertSendable('store', campaign),
    ).rejects.toMatchObject({ code: 'CAMPAIGN_TEMPLATE_NOT_SENDABLE' });
  });

  it('refuses a draft whose variables do not match the template', async () => {
    await expect(
      serviceWith({}).assertSendable('store', {
        ...campaign,
        content: { variables: [variables[0]] },
      }),
    ).rejects.toMatchObject({ code: 'CAMPAIGN_TEMPLATE_VARIABLES' });
  });
});

describe('templatePauseReason', () => {
  const approved = { status: 'approved', category: 'marketing', qualityRating: 'green' };

  it.each(['rejected', 'paused', 'disabled'])('pauses for a %s template', (status) => {
    expect(templatePauseReason({ ...approved, status })).toBe('template_rejected');
  });

  it('pauses for a template Meta moved out of marketing and one rated red', () => {
    expect(templatePauseReason({ ...approved, category: 'utility' })).toBe('template_rejected');
    expect(templatePauseReason({ ...approved, qualityRating: 'red' })).toBe('whatsapp_quality');
  });

  it('waits for a template back in review and sends an approved one', () => {
    expect(templatePauseReason({ ...approved, status: 'pending' })).toBeUndefined();
    expect(templatePauseReason({ ...approved, qualityRating: 'yellow' })).toBeUndefined();
    expect(templatePauseReason(approved)).toBeUndefined();
  });
});
