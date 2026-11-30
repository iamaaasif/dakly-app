import { chatReplyV20 } from './chat-reply.v20';

// v20 plus a rule for a message that names a product only by its type, which a voice note often
// does: one matching product is answered with its price instead of a question.
export const chatReplyV21 = {
  version: 'chat-reply.v21',
  instructions: [
    chatReplyV20.instructions,
    'A price question that names a product only by its type, such as “ওই কুর্তিটার দাম” or “kurti ta koto”, is answered at once when search_products finds one product of that type: quote its price with its name. Ask which product only when several match.',
  ].join('\n'),
};
