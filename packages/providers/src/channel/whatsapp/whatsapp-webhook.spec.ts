import { describe, expect, it } from 'vitest';

import { parseMetaOwnerMessages, parseMetaWebhook } from '../meta/meta-webhook';
import {
  parseWhatsAppMessages,
  parseWhatsAppOwnerMessages,
  parseWhatsAppReceipts,
} from './whatsapp-webhook';

function delivery(messages: unknown[]) {
  return {
    object: 'whatsapp_business_account',
    entry: [
      {
        id: '2001001',
        changes: [
          {
            field: 'messages',
            value: {
              messaging_product: 'whatsapp',
              metadata: { display_phone_number: '8801700000000', phone_number_id: '2002001' },
              contacts: [{ profile: { name: 'রিনা' }, wa_id: '8801711111111' }],
              messages,
            },
          },
        ],
      },
    ],
  };
}

const text = {
  id: 'wamid.A1',
  from: '8801711111111',
  timestamp: '1795053600',
  type: 'text',
  text: { body: 'দাম কত?' },
};

describe('WhatsApp webhook messages', () => {
  it('reads a text message with the number id that received it', () => {
    expect(parseWhatsAppMessages(delivery([text]))).toEqual([
      {
        channel: 'whatsapp',
        accountExternalId: '2002001',
        externalConversationId: '8801711111111',
        externalMessageId: 'wamid.A1',
        senderExternalId: '8801711111111',
        text: 'দাম কত?',
        attachments: [],
        referral: null,
        sentAt: new Date(1795053600000),
      },
    ]);
  });

  it('reads a picture, a voice note and a file as attachments with their captions', () => {
    const [picture, voice, file, silent] = parseWhatsAppMessages(
      delivery([
        { ...text, id: 'wamid.M1', type: 'image', image: { id: '1001', caption: 'এই শাড়ি আছে?' } },
        { ...text, id: 'wamid.M2', type: 'audio', audio: { id: '1002', voice: true } },
        { ...text, id: 'wamid.M3', type: 'document', document: { id: '1003', filename: 'a.pdf' } },
        { ...text, id: 'wamid.M4', type: 'sticker', sticker: { id: '1004' } },
      ]),
    );
    expect(picture).toMatchObject({
      text: 'এই শাড়ি আছে?',
      attachments: [{ kind: 'image', url: 'https://graph.facebook.com/v27.0/1001' }],
    });
    expect(voice).toMatchObject({
      text: null,
      attachments: [{ kind: 'voice', url: 'https://graph.facebook.com/v27.0/1002' }],
    });
    expect(file).toMatchObject({ attachments: [{ kind: 'file' }] });
    expect(silent).toBeUndefined();
  });

  it('reads the title of a tapped button or list row', () => {
    const messages = parseWhatsAppMessages(
      delivery([
        { ...text, id: 'wamid.B1', type: 'button', button: { text: 'অর্ডার করব' } },
        {
          ...text,
          id: 'wamid.B2',
          type: 'interactive',
          interactive: { type: 'list_reply', list_reply: { id: 'x', title: 'নীল' } },
        },
      ]),
    );
    expect(messages.map(({ text: value }) => value)).toEqual(['অর্ডার করব', 'নীল']);
  });

  it('keeps the ad a customer came from', () => {
    const [message] = parseWhatsAppMessages(
      delivery([
        {
          ...text,
          referral: {
            source_type: 'ad',
            source_id: '120001',
            headline: 'ঈদ অফার',
            image_url: 'https://scontent.example.test/ad.jpg',
          },
        },
      ]),
    );
    expect(message?.referral).toEqual({
      adId: '120001',
      postId: null,
      title: 'ঈদ অফার',
      photoUrl: 'https://scontent.example.test/ad.jpg',
    });
  });

  it('skips messages it cannot read as text and malformed ones', () => {
    expect(
      parseWhatsAppMessages(
        delivery([
          { ...text, id: 'wamid.C1', type: 'image', image: { id: 'media-1' } },
          { ...text, id: 'wamid.C2', text: { body: '   ' } },
          { ...text, id: 'wamid.C3', from: 'not-a-number' },
        ]),
      ),
    ).toEqual([]);
  });

  it('ignores status updates and other Meta objects', () => {
    const statuses = delivery([]);
    expect(parseWhatsAppMessages(statuses)).toEqual([]);
    expect(parseWhatsAppMessages({ object: 'page', entry: [{ id: '1', changes: [] }] })).toEqual(
      [],
    );
  });

  it('is part of what the Meta intake reads', () => {
    expect(parseMetaWebhook(delivery([text]))).toHaveLength(1);
  });
});

describe('WhatsApp webhook statuses', () => {
  const status = (value: string, errors?: { code: number; title: string }[]) => ({
    object: 'whatsapp_business_account',
    entry: [
      {
        id: '2001001',
        changes: [
          {
            field: 'messages',
            value: {
              metadata: { phone_number_id: '2002001' },
              statuses: [
                {
                  id: 'wamid.S1',
                  status: value,
                  timestamp: '1795053660',
                  recipient_id: '8801711111111',
                  errors,
                },
              ],
            },
          },
        ],
      },
    ],
  });

  it('turns delivered and read statuses into receipts for the sent message', () => {
    expect(parseWhatsAppReceipts(status('read'))).toEqual([
      {
        channel: 'whatsapp',
        kind: 'read',
        accountExternalId: '2002001',
        recipientExternalId: '8801711111111',
        externalMessageIds: ['wamid.S1'],
        occurredAt: new Date(1795053660000),
      },
    ]);
    expect(parseWhatsAppReceipts(status('delivered'))).toHaveLength(1);
  });

  it('turns a failed status into a receipt with Meta’s error code', () => {
    const failed = status('failed', [{ code: 131049, title: 'Marketing limit' }]);
    expect(parseWhatsAppReceipts(failed)).toEqual([
      {
        channel: 'whatsapp',
        kind: 'failed',
        failureCode: 131049,
        accountExternalId: '2002001',
        recipientExternalId: '8801711111111',
        externalMessageIds: ['wamid.S1'],
        occurredAt: new Date(1795053660000),
      },
    ]);
  });

  it('ignores sent statuses and failed ones without an error code', () => {
    expect(parseWhatsAppReceipts(status('sent'))).toEqual([]);
    expect(parseWhatsAppReceipts(status('failed'))).toEqual([]);
  });
});

describe('WhatsApp owner echoes', () => {
  function echoes(items: unknown[]) {
    return {
      object: 'whatsapp_business_account',
      entry: [
        {
          id: '2001001',
          changes: [
            {
              field: 'smb_message_echoes',
              value: {
                messaging_product: 'whatsapp',
                metadata: { display_phone_number: '8801700000000', phone_number_id: '2002001' },
                message_echoes: items,
              },
            },
          ],
        },
      ],
    };
  }
  const echo = {
    from: '8801700000000',
    to: '8801711111111',
    id: 'wamid.E1',
    timestamp: '1795053600',
    type: 'text',
    text: { body: 'জি, কালকে পাবেন' },
  };

  it('reads what the owner typed in the app, addressed to the customer', () => {
    expect(parseMetaOwnerMessages(echoes([echo]))).toEqual([
      {
        channel: 'whatsapp',
        accountExternalId: '2002001',
        recipientExternalId: '8801711111111',
        externalMessageId: 'wamid.E1',
        text: 'জি, কালকে পাবেন',
        sentAt: new Date(1795053600 * 1000),
      },
    ]);
  });

  it('keeps a picture as a message without text', () => {
    const [message] = parseWhatsAppOwnerMessages(
      echoes([{ ...echo, type: 'image', text: undefined }]),
    );
    expect(message?.text).toBeNull();
  });

  it('skips malformed echoes and does not read them as customer messages', () => {
    const payload = echoes([{ ...echo, to: 'abc' }, { id: 'x' }]);
    expect(parseWhatsAppOwnerMessages(payload)).toEqual([]);
    expect(parseWhatsAppMessages(echoes([echo]))).toEqual([]);
    expect(parseWhatsAppReceipts(echoes([echo]))).toEqual([]);
  });
});
