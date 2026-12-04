import {
  isAwaitingReading,
  isUnreadablePhoto,
  messageAttachmentsSchema,
} from '@dakly/contracts/chats';

import type { InboxService } from '../messaging/inbox.service';
import { MINUTE_MS } from '../platform/time';
import { productDiscountRequest, requestedDiscountPoisha } from './manipulation-screen';
import { MESSAGE_LENGTH, shorten } from './message-shortening';
import type { ShopRules } from './shop-rules';
import type { ToolScope } from './tool-scope';

export type Turn = NonNullable<Awaited<ReturnType<InboxService['aiReplyTurn']>>>;
export type EligibleTurn = {
  turn: Turn;
  target: {
    contactId: string;
    channel: Turn['channel'];
    connectionId: string;
    identityId: string;
  };
  recipientExternalId: string;
  debounceSeconds: number;
  claimTimeoutMinutes: number | null;
  productCardStyle: 'buttons' | 'text';
  rules: ShopRules;
};

export const MEDIA_WAIT_MS = 3000;
const MEDIA_WAIT_LIMIT_MS = 3 * MINUTE_MS;
// A burst never adds more than this to a model call; the newest messages win.
const BURST_LENGTH = 3000;
// The manipulation screen is a cheap word match, so it reads far more than a model may.
const SCREEN_LENGTH = 20_000;
// This many customer messages inside the window is a flood, not a chat; no model reads it.
const FLOOD_MESSAGES = 20;
const FLOOD_WINDOW_MS = 10 * MINUTE_MS;

export function isFlood(turn: Turn): boolean {
  const oldest = turn.inbound[FLOOD_MESSAGES - 1];
  return (
    oldest !== undefined &&
    turn.latest.createdAt.getTime() - oldest.createdAt.getTime() < FLOOD_WINDOW_MS
  );
}

// The model is told in a block, not in the customer's texts, so the note never reaches a product search.
export const photoNotOpenedBlock =
  '<photo_not_opened>The customer sent a photo that could not be opened.</photo_not_opened>';

const wordsOf = ({ mediaText, body }: { mediaText: string | null; body: string | null }) =>
  [mediaText, body].filter((text): text is string => Boolean(text));

// The latest sender's messages that arrived close together, answered as one turn.
export function burstText(turn: Turn, delay: number, now: Date) {
  const texts: string[] = [];
  const screenTexts: string[] = [];
  const messageIds: string[] = [];
  let awaitingMedia = false;
  let photoNotOpened = false;
  let length = 0;
  let previous = turn.latest.createdAt.getTime();
  for (const message of turn.inbound) {
    if (message.senderIdentityId !== turn.latest.senderIdentityId) break;
    const receivedAt = message.createdAt.getTime();
    if (previous - receivedAt > delay) break;
    messageIds.push(message.id);
    for (const text of wordsOf(message)) {
      if (length < BURST_LENGTH) {
        texts.push(shorten(text));
        screenTexts.push(text.slice(0, SCREEN_LENGTH));
      }
      length += Math.min(text.length, MESSAGE_LENGTH);
    }
    const attachments = messageAttachmentsSchema.parse(message.attachments ?? []);
    const waitedTooLong = now.getTime() - receivedAt >= MEDIA_WAIT_LIMIT_MS;
    if (attachments.some(isAwaitingReading) && !waitedTooLong) awaitingMedia = true;
    if (attachments.some((attachment) => isUnreadablePhoto(attachment, waitedTooLong)))
      photoNotOpened = true;
    previous = receivedAt;
  }
  return {
    texts: texts.reverse(),
    screenTexts,
    messageIds,
    awaitingMedia,
    photoNotOpened,
    ...discountScope(turn.latest),
  };
}

function discountScope(message: Turn['latest']) {
  const latest = message.body?.slice(0, SCREEN_LENGTH) ?? '';
  const request = productDiscountRequest(latest);
  return {
    discountAskMessageId: request ? message.id : undefined,
    requestedPricePoisha: request ? requestedDiscountPoisha(request) : undefined,
  };
}

type TurnSnapshot = { target: { contactId: string }; turn: Turn };

export function replyToolChat(
  conversationId: string,
  channel: NonNullable<ToolScope['chat']>['channel'],
  {
    discountAskMessageId,
    requestedPricePoisha,
    strippedMessageIds,
    photoNotOpened,
  }: Pick<
    ReturnType<typeof burstText>,
    'discountAskMessageId' | 'requestedPricePoisha' | 'photoNotOpened'
  > & {
    strippedMessageIds?: string[];
  },
): NonNullable<ToolScope['chat']> {
  return {
    conversationId,
    channel,
    discountAskMessageId,
    requestedPricePoisha,
    strippedMessageIds,
    photoNotOpened,
  };
}

// True when the same customer has the same messages in the same chat version, so nothing arrived
// while the model was working.
export function isSameTurn(current: TurnSnapshot, before: TurnSnapshot) {
  return (
    current.target.contactId === before.target.contactId &&
    current.turn.version === before.turn.version &&
    current.turn.inbound.length === before.turn.inbound.length &&
    current.turn.inbound.every(({ id }, index) => id === before.turn.inbound[index]?.id)
  );
}
