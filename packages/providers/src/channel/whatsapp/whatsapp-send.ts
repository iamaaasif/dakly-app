import { z } from 'zod';

import {
  MetaRequestError,
  type ChannelCredentials,
  type SendResult,
  type WhatsAppSendTemplate,
} from '../channel-driver';
import { graphRequest } from '../meta/meta-graph-request';

const requestTimeoutMs = 5000;
const sendResponseSchema = z.object({
  messages: z.array(z.object({ id: z.string().min(1) })).min(1),
});

type WhatsAppReply = {
  externalConversationId: string;
  text: string;
  template?: WhatsAppSendTemplate;
};

function messageContent({ text, template }: Pick<WhatsAppReply, 'text' | 'template'>) {
  if (!template) return { type: 'text', text: { body: text, preview_url: false } };
  const components = [
    ...(template.headerImageUrl
      ? [
          {
            type: 'header',
            parameters: [{ type: 'image', image: { link: template.headerImageUrl } }],
          },
        ]
      : []),
    ...(template.parameters.length > 0
      ? [
          {
            type: 'body',
            parameters: template.parameters.map((value) => ({ type: 'text', text: value })),
          },
        ]
      : []),
  ];
  return {
    type: 'template',
    template: {
      name: template.name,
      language: { code: template.language },
      ...(components.length > 0 ? { components } : {}),
    },
  };
}

export async function sendWhatsAppMessage(
  { accountExternalId, accessToken }: ChannelCredentials,
  { externalConversationId, text, template }: WhatsAppReply,
): Promise<SendResult> {
  const response = await graphRequest(
    `${encodeURIComponent(accountExternalId)}/messages`,
    {},
    sendResponseSchema,
    {
      method: 'POST',
      accessToken,
      signal: AbortSignal.timeout(requestTimeoutMs),
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        to: externalConversationId,
        ...messageContent({ text, template }),
      }),
    },
  );
  const [sent] = response.messages;
  if (!sent) throw new MetaRequestError('invalid_response');
  return { externalMessageId: sent.id };
}
