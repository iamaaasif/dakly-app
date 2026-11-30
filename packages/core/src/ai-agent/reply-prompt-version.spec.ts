import { describe, expect, it } from 'vitest';

import { chatReplyV20 } from './prompts/chat-reply.v20';
import { promptWith } from './reply-prompt-version';

describe('reply prompt for the channel', () => {
  it('adds the text-only rule and its version on WhatsApp only', () => {
    const whatsapp = promptWith(chatReplyV20, undefined, undefined, 'whatsapp');
    expect(whatsapp.version).toBe('chat-reply.v20+whatsapp-text-only.v1');
    expect(whatsapp.instructions).toContain('Never send, attach, share or offer to send a photo');
    const messenger = promptWith(chatReplyV20, undefined, undefined, 'messenger');
    expect(messenger.version).toBe('chat-reply.v20');
    expect(messenger.instructions).toBe(chatReplyV20.instructions);
  });
});
