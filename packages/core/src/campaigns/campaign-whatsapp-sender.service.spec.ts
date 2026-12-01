import { describe, expect, it, vi } from 'vitest';

import type { ContactsService } from '../contacts/contacts.service';
import type { WhatsAppChatService } from '../messaging/whatsapp-chat.service';
import { AppError } from '../platform/errors/app-error';
import type { CampaignMessengerSender } from './campaign-messenger-sender.service';
import type { ClaimableRecipient } from './campaign-sending.repository';
import type { CampaignTemplateService } from './campaign-template.service';
import { CampaignWhatsAppSender } from './campaign-whatsapp-sender.service';
import type { LockedCampaign } from './campaigns.repository';

const CONNECTION_ID = 'a3d1e0a6-61b7-4f3a-9d6c-0d8b5a2f7c11';
const campaign = {
  channelConnectionId: CONNECTION_ID,
  content: {
    variables: [
      { kind: 'first_name', fallback: 'আপু' },
      { kind: 'text', text: 'ঈদে ২০% ছাড়' },
    ],
  },
} as unknown as LockedCampaign;
const recipient = { id: 'r1', contactId: 'c1' } as unknown as ClaimableRecipient;
const template = {
  name: 'eid_offer',
  language: 'bn',
  body: 'হ্যালো {{1}}, {{2}}',
};

function senderWith({
  sendable = true,
  headerFormat = null as 'image' | null,
  name = 'রিনা আক্তার',
  chat = { identityId: 'i1', address: '8801812345678' } as {
    identityId: string;
    address: string;
  } | null,
} = {}) {
  const templates = {
    assertSendable: vi.fn(async () => {
      if (!sendable)
        throw new AppError('CAMPAIGN_TEMPLATE_NOT_SENDABLE', { status: 409, message: 'no' });
      return { ...template, headerFormat };
    }),
  } as unknown as CampaignTemplateService;
  const contacts = { findRecipient: async () => ({ name }) } as unknown as ContactsService;
  const open = vi.fn(async () => chat ?? undefined);
  const deliver = vi.fn(async () => false);
  const sender = new CampaignWhatsAppSender(
    templates,
    contacts,
    { open } as unknown as WhatsAppChatService,
    { deliver } as unknown as CampaignMessengerSender,
  );
  return { sender, open, deliver };
}

describe('CampaignWhatsAppSender', () => {
  it("fills the template with the recipient's first name and the owner's text", async () => {
    const { sender } = senderWith();

    const prepared = await sender.body('store', campaign, recipient);

    expect(prepared).toMatchObject({
      body: 'হ্যালো রিনা, ঈদে ২০% ছাড়',
      whatsapp: {
        connectionId: CONNECTION_ID,
        template: { name: 'eid_offer', language: 'bn', parameters: ['রিনা', 'ঈদে ২০% ছাড়'] },
      },
    });
  });

  it('sends the header image only to a template that has an image header', async () => {
    const withImage = {
      ...campaign,
      content: { ...campaign.content, imageUrl: 'https://cdn.example.com/offer.jpg' },
    } as unknown as LockedCampaign;

    const plain = await senderWith().sender.body('store', withImage, recipient);
    const picture = await senderWith({ headerFormat: 'image' }).sender.body(
      'store',
      withImage,
      recipient,
    );

    expect(plain?.whatsapp.template.headerImageUrl).toBeUndefined();
    expect(picture?.whatsapp.template.headerImageUrl).toBe('https://cdn.example.com/offer.jpg');
  });

  it('uses the fallback word for a contact with no name', async () => {
    const { sender } = senderWith({ name: '' });

    const prepared = await sender.body('store', campaign, recipient);

    expect(prepared?.whatsapp.template.parameters[0]).toBe('আপু');
  });

  it('sends nothing when Meta has paused or rejected the template since approval', async () => {
    const { sender } = senderWith({ sendable: false });

    expect(await sender.body('store', campaign, recipient)).toBeUndefined();
  });

  it("opens the chat on the contact's WhatsApp id, then sends in it", async () => {
    const { sender, open, deliver } = senderWith();
    const whatsapp = {
      connectionId: CONNECTION_ID,
      template: { name: 'eid_offer', language: 'bn', parameters: [] },
    };

    const refused = await sender.deliver('store', {
      campaignId: 'camp',
      recipient,
      claimedAt: new Date(),
      body: 'হ্যালো',
      whatsapp,
      destination: '01812345678',
    });

    expect(refused).toBe(false);
    expect(open).toHaveBeenCalledWith('store', {
      connectionId: CONNECTION_ID,
      contactId: 'c1',
      externalId: '8801812345678',
    });
    expect(deliver).toHaveBeenCalledWith(
      'store',
      expect.objectContaining({
        chat: { channel: 'whatsapp', ...whatsapp, identityId: 'i1' },
      }),
    );
  });

  it('puts the recipient back when the number belongs to another contact', async () => {
    const { sender, deliver } = senderWith({ chat: null });

    const refused = await sender.deliver('store', {
      campaignId: 'camp',
      recipient,
      claimedAt: new Date(),
      body: 'হ্যালো',
      whatsapp: {
        connectionId: CONNECTION_ID,
        template: { name: 'x', language: 'bn', parameters: [] },
      },
      destination: '01812345678',
    });

    expect(refused).toBe(true);
    expect(deliver).not.toHaveBeenCalled();
  });
});
