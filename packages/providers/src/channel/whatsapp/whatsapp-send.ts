import { z } from 'zod';

import { MetaRequestError, type ChannelCredentials, type SendResult } from '../channel-driver';
import { graphRequest } from '../meta/meta-graph-request';

const requestTimeoutMs = 5000;
const sendResponseSchema = z.object({
  messages: z.array(z.object({ id: z.string().min(1) })).min(1),
});

type TextReply = { externalConversationId: string; text: string };

export async function sendWhatsAppText(
  { accountExternalId, accessToken }: ChannelCredentials,
  { externalConversationId, text }: TextReply,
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
        type: 'text',
        text: { body: text, preview_url: false },
      }),
    },
  );
  const [sent] = response.messages;
  if (!sent) throw new MetaRequestError('invalid_response');
  return { externalMessageId: sent.id };
}
