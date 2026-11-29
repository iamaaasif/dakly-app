// Closing an order can take a product search, a delivery lookup and draft_order before the reply.
export const MAX_REPLY_ROUNDS = 6;

// The last round takes no tools, so a model that kept searching still writes its reply.
export const lastRoundBlock =
  '<last_round>No more tool calls are possible. Reply now from the results above; when something is still missing, ask the customer for it.</last_round>';

export const roundInput = (context: string, transcript: string, round: number) =>
  round === MAX_REPLY_ROUNDS ? `${context}${transcript}\n${lastRoundBlock}` : context + transcript;
