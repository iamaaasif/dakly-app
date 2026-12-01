import { describe, expect, it } from 'vitest';

import type { WhatsAppTemplatesService } from '../whatsapp-templates/whatsapp-templates.service';
import { CampaignTemplateService } from './campaign-template.service';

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

  it('refuses a template with a media header until a header image can be sent', async () => {
    await expect(
      serviceWith({ hasMediaHeader: true }).assertSendable('store', campaign),
    ).rejects.toMatchObject({ code: 'CAMPAIGN_TEMPLATE_HEADER_UNSUPPORTED' });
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
