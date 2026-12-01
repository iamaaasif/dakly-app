import { afterEach, describe, expect, it, vi } from 'vitest';

import { sendWhatsAppTemplate } from './whatsapp-send';

const credentials = { accountExternalId: '1055', accessToken: 'token' };

describe('sendWhatsAppTemplate', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('posts the template name, language and body values in order', async () => {
    const fetchMock = vi.fn(async () =>
      Response.json({ messages: [{ id: 'wamid.ABC' }] }, { status: 200 }),
    );
    vi.stubGlobal('fetch', fetchMock);

    const sent = await sendWhatsAppTemplate(credentials, {
      externalConversationId: '8801712345678',
      template: { name: 'eid_offer', language: 'bn', bodyParameters: ['রিনা', 'ঈদ অফার'] },
    });

    expect(sent).toEqual({ externalMessageId: 'wamid.ABC' });
    const [url, init] = fetchMock.mock.calls[0] as unknown as [URL, RequestInit];
    expect(url.pathname).toContain('/1055/messages');
    expect(JSON.parse(init.body as string)).toMatchObject({
      to: '8801712345678',
      type: 'template',
      template: {
        name: 'eid_offer',
        language: { code: 'bn' },
        components: [
          {
            type: 'body',
            parameters: [
              { type: 'text', text: 'রিনা' },
              { type: 'text', text: 'ঈদ অফার' },
            ],
          },
        ],
      },
    });
  });

  it('sends a template without variables with no components', async () => {
    const fetchMock = vi.fn(async () => Response.json({ messages: [{ id: 'wamid.DEF' }] }));
    vi.stubGlobal('fetch', fetchMock);

    await sendWhatsAppTemplate(credentials, {
      externalConversationId: '8801712345678',
      template: { name: 'hello', language: 'en', bodyParameters: [] },
    });

    const [, init] = fetchMock.mock.calls[0] as unknown as [URL, RequestInit];
    expect(JSON.parse(init.body as string).template.components).toEqual([]);
  });
});
