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

type WhatsAppReply = {
  externalConversationId: string;
  text: string;
  template?: WhatsAppTemplateSend;
};

// A template goes out as Meta's template message, which is the only kind allowed after the
// customer's 24-hour window has closed. The text is then only what the chat history shows.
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
        ...(template
          ? {
              type: 'template',
              template: {
                name: template.name,
                language: { code: template.language },
                components: template.bodyParameters.length
                  ? [
                      {
                        type: 'body',
                        parameters: template.bodyParameters.map((value) => ({
                          type: 'text',
                          text: value,
                        })),
                      },
                    ]
                  : [],
              },
            }
          : { type: 'text', text: { body: text, preview_url: false } }),
      }),
    },
  );
  const [sent] = response.messages;
  if (!sent) throw new MetaRequestError('invalid_response');
  return { externalMessageId: sent.id };
}
