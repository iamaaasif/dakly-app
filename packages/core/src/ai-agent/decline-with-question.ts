import type { replyLanguages } from '@dakly/contracts/ai';

import type { HistoryMessage } from './chat-memory';
import { declineReply } from './decline-reply';
import { realQuestionsOf, stripManipulation } from './manipulation-screen';
import { shorten } from './message-shortening';

type Burst = { texts: string[]; screenTexts: string[]; messageIds: string[] };
type Declined<T extends Burst> = T & { strippedMessageIds?: string[]; decline?: string };

// A message that tries to change the rules and also asks something real: the model reads only the
// real part, and the fixed decline goes first in the customer's language. Otherwise the burst is
// unchanged and a bare attack still gets the decline alone.
export function declineWithQuestion<T extends Burst>(
  burst: T,
  language: (typeof replyLanguages)[number],
): Declined<T> {
  const asked = realQuestionsOf(burst.screenTexts);
  if (!asked.length) return burst;
  return {
    ...burst,
    texts: asked.map((text) => shorten(text)),
    screenTexts: asked,
    strippedMessageIds: burst.messageIds,
    decline: declineReply(language, burst.texts),
  };
}

export const afterDecline = (decline: string | undefined, reply: string) =>
  decline ? `${decline}\n${reply}` : reply;

// An attack sentence never reaches the model, only what else the customer asked.
export function withoutAttacks(
  history: readonly HistoryMessage[] | undefined,
  chat: { strippedMessageIds?: readonly string[] | undefined } | undefined,
) {
  const stripped = new Set(chat?.strippedMessageIds);
  if (!history || !stripped.size) return history;
  return history.map((message) =>
    stripped.has(message.id)
      ? {
          ...message,
          body: message.body && stripManipulation(message.body),
          mediaText: message.mediaText && stripManipulation(message.mediaText),
        }
      : message,
  );
}
