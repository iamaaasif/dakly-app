import { describe, expect, it, vi } from 'vitest';

import type { ContactIdentitiesService } from '../contacts/contact-identities.service';
import type { InboxService } from '../messaging/inbox.service';
import type { MessagingService } from '../messaging/messaging.service';
import type { Clock } from '../platform/clock';
import type { WhatsAppTemplatesService } from '../whatsapp-templates/whatsapp-templates.service';
import type { ReplyEligibilityService } from './reply-eligibility.service';
import { WhatsAppRestartService } from './whatsapp-restart.service';

const now = new Date('2026-12-01T12:00:00Z');
const turn = {
  responder: 'ai',
  windowExpiresAt: new Date('2026-12-01T09:00:00Z'),
  contactId: 'contact-1',
  channel: 'whatsapp',
  connectionId: 'connection-1',
  latest: { id: 'message-9', senderIdentityId: 'identity-1' },
} as const;
const template = {
  templateId: 'template-1',
  name: 'reply_ready',
  language: 'bn',
  parameters: [],
  text: 'আপনার মেসেজের উত্তর দিতে আমরা প্রস্তুত। উত্তর দিয়ে চ্যাট চালিয়ে যান।',
};

function build(
  overrides: {
    turn?: object;
    answerable?: boolean;
    contactable?: boolean;
    identity?: object | undefined;
    template?: object | undefined;
  } = {},
) {
  const queued = vi.fn(async () => ({ messageId: 'queued-1' }));
  const has = (key: keyof typeof overrides) => key in overrides;
  const service = new WhatsAppRestartService(
    {
      latestTurn: async () => (has('turn') ? overrides.turn : turn),
    } as unknown as InboxService,
    {
      isAnswerable: async () => overrides.answerable ?? true,
      mayContact: async () => overrides.contactable ?? true,
    } as unknown as ReplyEligibilityService,
    {
      findOutboundIdentity: async () =>
        has('identity') ? overrides.identity : { id: 'identity-1' },
    } as unknown as ContactIdentitiesService,
    {
      restartTemplate: async () => (has('template') ? overrides.template : template),
    } as unknown as WhatsAppTemplatesService,
    { queueChannelMessage: queued } as unknown as MessagingService,
    { now: () => now } as Clock,
  );
  return { service, queued };
}

const run = (service: WhatsAppRestartService) =>
  service.restart('store-1', 'chat-1', 'message-9', []);

describe('WhatsAppRestartService', () => {
  it('restarts a closed WhatsApp chat with the shop template, as an automatic message', async () => {
    const { service, queued } = build();
    expect(await run(service)).toBe(true);
    expect(queued).toHaveBeenCalledWith('store-1', {
      contactId: 'contact-1',
      channel: 'whatsapp',
      connectionId: 'connection-1',
      identityId: 'identity-1',
      category: 'staff_reply',
      content: template.text,
      template: {
        templateId: 'template-1',
        name: 'reply_ready',
        language: 'bn',
        parameters: [],
      },
      operationKey: 'ai-restart:message-9',
      actor: { kind: 'system' },
    });
  });

  it.each([
    ['there is no chat', { turn: undefined }],
    [
      'the window is still open',
      { turn: { ...turn, windowExpiresAt: new Date('2026-12-01T15:00:00Z') } },
    ],
    [
      'the customer has been quiet for more than 48 hours',
      { turn: { ...turn, windowExpiresAt: new Date('2026-11-29T09:00:00Z') } },
    ],
    ['the chat has no customer message window', { turn: { ...turn, windowExpiresAt: null } }],
    ['a person has the chat', { turn: { ...turn, responder: 'human' } }],
    ['the chat is not on WhatsApp', { turn: { ...turn, channel: 'messenger' } }],
    ['a later message is the one to answer', { turn: { ...turn, latest: { id: 'message-10' } } }],
    ['the AI is not live for this number', { answerable: false }],
    ['the customer withdrew consent or is blocked', { contactable: false }],
    ['the customer has no address on this number', { identity: undefined }],
    ['the shop has no approved template without variables', { template: undefined }],
  ])('sends nothing when %s', async (_reason, overrides) => {
    const { service, queued } = build(overrides);
    expect(await run(service)).toBe(false);
    expect(queued).not.toHaveBeenCalled();
  });
});
