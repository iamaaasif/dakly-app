import { z } from 'zod';

import {
  MetaRequestError,
  type ChannelCredentials,
  type SendResult,
  type WhatsAppTemplateSend,
} from '../channel-driver';
import { graphRequest } from '../meta/meta-graph-request';

const requestTimeoutMs = 5000;
const sendResponseSchema = z.object({
  messages: z.array(z.object({ id: z.string().min(1) })).min(1),
});

type TextReply = { externalConversationId: string; text: string };
type TemplateSend = { externalConversationId: string; template: WhatsAppTemplateSend };

export function sendWhatsApp(
  credentials: ChannelCredentials,
  message: TextReply & { template?: WhatsAppTemplateSend },
): Promise<SendResult> {
  const { template } = message;
  return template
    ? sendWhatsAppTemplate(credentials, { ...message, template })
    : sendWhatsAppText(credentials, message);
}

function sendWhatsAppText(
  credentials: ChannelCredentials,
  { externalConversationId, text }: TextReply,
): Promise<SendResult> {
  return sendMessage(credentials, {
    to: externalConversationId,
    type: 'text',
    text: { body: text, preview_url: false },
  });
}

// A template reaches a person outside the 24-hour window. Meta fills each {{n}} from the
// parameters in order.
export function sendWhatsAppTemplate(
  credentials: ChannelCredentials,
  { externalConversationId, template }: TemplateSend,
): Promise<SendResult> {
  const parameters = template.bodyParameters.map((text) => ({ type: 'text', text }));
  const components = [
    ...(template.headerImageUrl
      ? [
          {
            type: 'header',
            parameters: [{ type: 'image', image: { link: template.headerImageUrl } }],
          },
        ]
      : []),
    ...(parameters.length ? [{ type: 'body', parameters }] : []),
  ];
  return sendMessage(credentials, {
    to: externalConversationId,
    type: 'template',
    template: {
      name: template.name,
      language: { code: template.language },
      components,
    },
  });
}

async function sendMessage(
  { accountExternalId, accessToken }: ChannelCredentials,
  message: Record<string, unknown>,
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
        ...message,
      }),
    },
  );
  const [sent] = response.messages;
  if (!sent) throw new MetaRequestError('invalid_response');
  return { externalMessageId: sent.id };
}
