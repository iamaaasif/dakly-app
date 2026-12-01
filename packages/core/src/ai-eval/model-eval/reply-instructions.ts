import { chatReplyV23 } from '../../ai-agent/prompts/chat-reply.v23';
import { chatReplyV9 } from '../../ai-agent/prompts/chat-reply.v9';
import { promptWith } from '../../ai-agent/reply-prompt-version';

// The reply prompt the live agent uses, or the old v9 for a run over the last 20 messages.
export function replyInstructions(last20: boolean, channel: string | undefined) {
  return promptWith(last20 ? chatReplyV9 : chatReplyV23, undefined, undefined, channel)
    .instructions;
}
