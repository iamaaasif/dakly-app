import { describe, expect, it } from 'vitest';

import { chatReplyV23 } from './prompts/chat-reply.v23';
import { promptWith } from './reply-prompt-version';

describe('reply prompt for the channel', () => {
  it('adds the text-only rule and its version on WhatsApp only', () => {
    const whatsapp = promptWith(chatReplyV23, undefined, undefined, 'whatsapp');
    expect(whatsapp.version).toBe('chat-reply.v23+whatsapp-text-only.v1');
    expect(whatsapp.instructions).toContain('Never send, attach, share or offer to send a photo');
    const messenger = promptWith(chatReplyV23, undefined, undefined, 'messenger');
    expect(messenger.version).toBe('chat-reply.v23');
    expect(messenger.instructions).toBe(chatReplyV23.instructions);
  });
});
