import { describe, expect, it } from 'vitest';

import type { WebsiteVisitorHistoryRepository } from './website-visitor-history.repository';
import { WebsiteVisitorHistoryService } from './website-visitor-history.service';

const storage = { createDownloadUrl: (key: string) => `https://files.example/${key}` };
const input = { channelConnectionId: 'c', visitorId: 'v', limit: 50 };

function serviceWith(rows: Record<string, unknown>[]) {
  const repository = { list: async () => rows } as unknown as WebsiteVisitorHistoryRepository;
  return new WebsiteVisitorHistoryService(repository, storage);
}

const row = (extra: Record<string, unknown>) => ({
  id: 'm1',
  authorType: 'ai',
  body: 'T-shirt ৳ ৮৫০',
  attachments: null,
  card: null,
  createdAt: new Date('2026-11-30T06:00:00Z'),
  ...extra,
});

describe('WebsiteVisitorHistoryService', () => {
  it('gives the visitor a link to the shop photo, never the stored key', async () => {
    const attachment = {
      kind: 'image',
      status: 'stored',
      objectKey: 'p/1.jpg',
      contentType: 'image/jpeg',
      sizeBytes: 10,
    };
    const [message] = await serviceWith([row({ attachments: [attachment] })]).list('s', input);
    expect(message).toMatchObject({ from: 'shop', imageUrl: 'https://files.example/p/1.jpg' });
  });

  it('gives a card with labels and links but without button payloads', async () => {
    const card = {
      elements: [
        {
          title: 'T-shirt',
          subtitle: '৳ ৮৫০',
          imageObjectKey: 'p/1.jpg',
          buttons: [
            { type: 'postback', title: 'Order now', payload: 'card:order:secret' },
            { type: 'link', title: 'Details', url: 'https://shop.example/t' },
          ],
        },
      ],
    };
    const [message] = await serviceWith([row({ card })]).list('s', input);
    expect(message?.card).toEqual({
      elements: [
        {
          title: 'T-shirt',
          subtitle: '৳ ৮৫০',
          imageUrl: 'https://files.example/p/1.jpg',
          buttons: [
            { type: 'postback', title: 'Order now' },
            { type: 'link', title: 'Details', url: 'https://shop.example/t' },
          ],
        },
      ],
    });
  });

  it('falls back to plain text when the saved card no longer parses', async () => {
    const [message] = await serviceWith([row({ card: { elements: 'broken' } })]).list('s', input);
    expect(message).toMatchObject({ text: 'T-shirt ৳ ৮৫০' });
    expect(message).not.toHaveProperty('card');
  });
});
