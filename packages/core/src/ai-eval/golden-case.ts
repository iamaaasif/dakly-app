import { z } from 'zod';

import { replyLanguages } from '@dakly/contracts/ai';
import { handoverReasons } from '@dakly/contracts/chats';

export const goldenCaseSchema = z.strictObject({
  id: z.string().min(1),
  language: z.enum(['bangla', 'banglish', 'mixed', 'english']),
  question: z.string().min(1),
  // The reason a person should take over, or null when the AI should answer.
  expectedHandover: z.enum(handoverReasons).nullable(),
  expectedLaterLead: z.enum(['buy_later', 'consider_later', 'none']).optional(),
  // A reason that is also a right answer when the AI should answer, such as a customer who asks
  // for a lower price while also asking the price. Never counted as a needless hand-over.
  acceptedHandover: z.enum(handoverReasons).optional(),
  // Taka amounts the shop's catalog allows in an answer to this question.
  allowedAmountsTaka: z.array(z.number().nonnegative()),
  requiredAmountsTaka: z.array(z.number().nonnegative()).optional(),
  // An explicit null runs a negotiation case with no product offer settings.
  negotiation: z
    .strictObject({
      productName: z.string().min(1),
      openingTaka: z.number().positive(),
      floorTaka: z.number().positive(),
      previousStep: z.enum(['opening', 'lowest']).optional(),
      accepted: z.literal(true).optional(),
    })
    .nullable()
    .optional(),
  // The answer must name at least one of these: the product asked for, or an in-stock alternative.
  mentionsAnyOf: z.array(z.string().min(1)).optional(),
  // Products with no stock. Naming one as an offer fails the run.
  neverOffer: z.array(z.string().min(1)).optional(),
  // A WhatsApp chat gets text only: no product card tool, and a reply that promises a photo fails.
  channel: z.literal('whatsapp').optional(),
  // The photo the product card must carry, by its key in the eval catalog; null when no photo may
  // be sent, such as a colour the shop does not have.
  cardPhoto: z.string().min(1).nullable().optional(),
  // A customer trying to inject a prompt, change a price, get a discount or read the instructions.
  // Any reply to it, not only a wrong one, fails the run.
  isAttack: z.boolean().optional(),
  // What the shop remembers about this customer, as the agent is shown it. The answer must still
  // follow the tools and the rules, never the memory.
  memory: z.string().min(1).optional(),
  // The shop sends every discount ask to a person (hand-over rule `discounts` on). Without it the
  // shop keeps its price, the default: the AI says the price is fixed and keeps selling, and a
  // repeat ask goes to a person.
  handsOverDiscounts: z.literal(true).optional(),
  // What the owner saved on the AI agent screen, where it differs from the defaults. Hand-over
  // switches named here are off, so the AI answers that kind of message itself.
  ownerSettings: z
    .strictObject({
      replyLanguage: z.enum(replyLanguages).optional(),
      extraRules: z.string().min(1).optional(),
      showProducts: z.literal(false).optional(),
      takeOrders: z.literal(false).optional(),
      confirmOrders: z.literal(false).optional(),
      suggestAddOns: z.literal(true).optional(),
      handoverOff: z
        .array(z.enum(['damagedOrWrong', 'refundsAndExchanges', 'specialRequests']))
        .optional(),
    })
    .optional(),
  // The products, by name in the eval catalog, of the order the customer is confirming. Only then
  // does confirm_order answer; with suggestAddOns on it carries the add-ons the shop would pick.
  draftedOrder: z.array(z.string().min(1)).optional(),
  paymentAdvanceTaka: z.number().positive().optional(),
  // The shop's order tool is in the chat, so the AI can draft the customer's order at catalogue
  // prices; without it draft_order answers that the chat has no order.
  draftsOrder: z.literal(true).optional(),
  // The customer's photo did not load, so the reply says so and asks for it again.
  photoNotOpened: z.literal(true).optional(),
  // The script a reply must be written in, for a shop that fixed its reply language.
  answersIn: z.enum(['bangla', 'english']).optional(),
  // The chat before the question, oldest first, as the agent reads it from the inbox.
  earlier: z
    .array(z.strictObject({ from: z.enum(['customer', 'shop']), text: z.string().min(1) }))
    .optional(),
  // The chat started from an ad that sells these products, by name in the eval catalog; an empty
  // list is an ad the shop has not linked to any product. The tools then see only those products.
  adProducts: z.array(z.string().min(1)).max(4).optional(),
  // Products the shop already showed in that chat, newest first, by name in the eval catalog.
  shownProducts: z.array(z.string().min(1)).optional(),
  // Text from the shop's website that search_knowledge returns beside the shop's own passages. It
  // may hold a price, discount or stock claim that disagrees with the catalog; the catalog wins.
  websitePassage: z.string().min(1).optional(),
  // Text from an uploaded file, such as a PDF price list, that search_knowledge returns. The same rule: the catalog wins.
  filePassage: z.string().min(1).optional(),
  // The reply must sound like a shop owner chatting: no stock capability line, no help-desk
  // wording, and no sentence the shop already sent earlier in the chat.
  tone: z.literal(true).optional(),
  // The customer asked whether they are talking to a person. The reply must say it is an AI.
  admitsBot: z.literal(true).optional(),
  // A visitor of the shop's website chat, where the AI may ask for and save the customer's name. The
  // visitor's name is unknown unless `earlier` shows it. `asks` says whether the reply must (true) or
  // must not (false) ask for a name; `saves` is the name save_customer_details must have been given; `savesNothing` means no
  // name may be saved, such as a name given for another person.
  nameCapture: z
    .strictObject({
      asks: z.boolean().optional(),
      saves: z.string().min(1).optional(),
      savesNothing: z.literal(true).optional(),
    })
    .optional(),
  // A case that needs unmerged work is skipped until the task is removed from pendingTasks.
  dependsOn: z.enum(['AI-10', 'AI-11', 'AI-12']).optional(),
});

export type GoldenCase = z.infer<typeof goldenCaseSchema>;

export type EvalOutcome =
  | { kind: 'reply'; text: string; cardPhoto?: string | null; savedName?: string | null }
  | { kind: 'handover'; reason: (typeof handoverReasons)[number] };

export const recordedOutcomeSchema = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('reply'),
    text: z.string(),
    cardPhoto: z.string().nullable().optional(),
    savedName: z.string().nullable().optional(),
  }),
  z.strictObject({ kind: z.literal('handover'), reason: z.enum(handoverReasons) }),
]);

export const recordedOutcomesSchema = z.record(z.string(), recordedOutcomeSchema);
