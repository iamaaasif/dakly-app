import { factCheckFailedBlock, type FactCheckFailure } from './reply-fact-check';

// Closing an order can take a product search, a delivery lookup and draft_order before the reply.
export const MAX_REPLY_ROUNDS = 6;

// The last round takes no tools, so a model that kept searching still writes its reply.
export const lastRoundBlock =
  '<last_round>No more tool calls are possible. Reply now from the results above; when something is still missing, ask the customer for it.</last_round>';

export const roundInput = (context: string, transcript: string, round: number) =>
  round === MAX_REPLY_ROUNDS ? `${context}${transcript}\n${lastRoundBlock}` : context + transcript;

// The retry's first lines tell the model why its last reply was not sent.
export function rejectedBlock(rejected: { failure: FactCheckFailure; reply: string } | undefined) {
  return rejected ? `\n${factCheckFailedBlock(rejected.failure, rejected.reply)}` : '';
}
