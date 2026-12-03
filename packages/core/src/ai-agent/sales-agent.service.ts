import { Inject, Injectable } from '@nestjs/common';

import { getProductTool } from '@dakly/contracts/ai-agent-tools';
import { chatReplyOutputSchema } from '@dakly/contracts/chat-reply';
import { photoSearchText, type handoverReasons } from '@dakly/contracts/chats';

import { AdLinksService } from '../ad-links/ad-links.service';
import { AiRunsService } from '../ai/ai-runs.service';
import { AiService } from '../ai/ai.service';
import { ContactMemoryService } from '../contact-memory/contact-memory.service';
import { InboxService } from '../messaging/inbox.service';
import { Clock } from '../platform/clock';
import { loadEnv } from '../platform/config/env';
import { ProductsService } from '../products/products.service';
import { StoresService } from '../stores/stores.service';
import { AD_PRODUCT_LIMIT, AD_PRODUCTS_TOOL, adProducts, isAdContextFresh } from './ad-context';
import { describeProductCard, type ProductCard } from './card-messages';
import {
  conversationEntries,
  type ConversationEntry,
  type HistoryMessage,
  MATCH_PHOTO_TOOL,
  PRODUCTS_IN_CHAT_TOOL,
  productsInChat,
  recentlyShownProductIds,
  shownProductIds,
} from './chat-memory';
import { conversationBlocks, windowConversation } from './conversation-window';
import { withoutAttacks } from './decline-with-question';
import { shorten } from './message-shortening';
import type { OfferQuote } from './offer-lower-price';
import { isUnconfirmed } from './order-confirmation';
import { paymentLinkAuthorized } from './payment-link-authorization';
import { paymentLinkReply } from './payment-link-reply';
import { photoNotOpenedBlock } from './reply-burst';
import { checkReplyFacts, type FactCheckFailure } from './reply-fact-check';
import { replyMode, type Suggestion } from './reply-mode';
import { MAX_REPLY_ROUNDS, rejectedBlock, roundInput } from './reply-rounds';
import { customerLines, sourcesOf, withShownProducts } from './reply-sources';
import { type ToolScope, SalesAgentToolsService } from './sales-agent-tools.service';
import { type CompactDeliveryZone, shopBlock } from './shop-block';
import { refuseToolCall, type ShopRules, shopRulesBlock, toolHandover } from './shop-rules';

const REPLY_BUDGET_MS = 20_000;
const HISTORY_LENGTH = 20;
// The whole recent chat is read; the conversation window decides how much of it the model sees.
const REPLY_HISTORY_LENGTH = 300;
const PHOTO_QUERY_LENGTH = 1000;
const CARD_TOOL = 'send_product_card';

type Reason = (typeof handoverReasons)[number];
type ToolResult = { tool: string; result: object; quote?: OfferQuote };

export type ComposedReply =
  | {
      kind: 'reply';
      text: string;
      aiRunId: string;
      cards: ProductCard[];
      toolResults: object[];
      toolNames: string[];
      offerQuotes: OfferQuote[];
      earlierCustomerTexts: string[];
      sources: { tool: string; refs: string[] }[];
    }
  | { kind: 'handover'; reason: Reason; summary?: string }
  | { kind: 'busy' };

export type PreparedReply = {
  results: ToolResult[];
  scoped: ComposeInput;
  ad: { result: ToolResult } | undefined;
  inChat: ToolResult | undefined;
  history: readonly HistoryMessage[] | undefined;
  deliveryZones: CompactDeliveryZone[];
};

export type ComposeInput = ToolScope & { customerTexts: string[]; rules: ShopRules };

// Runs the model and the read-only tools. It sends nothing and holds no transaction.
@Injectable()
export class SalesAgentService {
  constructor(
    @Inject(AiService) private readonly ai: AiService,
    @Inject(SalesAgentToolsService) private readonly tools: SalesAgentToolsService,
    @Inject(InboxService) private readonly inbox: InboxService,
    @Inject(StoresService) private readonly stores: StoresService,
    @Inject(ProductsService) private readonly products: ProductsService,
    @Inject(ContactMemoryService) private readonly memory: ContactMemoryService,
    @Inject(AiRunsService) private readonly runs: AiRunsService,
    @Inject(AdLinksService) private readonly adLinks: AdLinksService,
    @Inject(Clock) private readonly clock: Clock,
  ) {}

  // A reply that fails the fact check is written once more with the failure named, so a slip such
  // as an invented amount does not cost the customer a person's wait. A second failure hands over.
  async compose(input: ComposeInput, prepared?: Promise<PreparedReply>): Promise<ComposedReply> {
    const first = await this.composeOnce(input, undefined, prepared);
    const failed = first.kind === 'reply' && (await this.factCheckFailure(input, first));
    if (first.kind !== 'reply' || !failed) return first;
    await this.runs.setOutcome(input.storeId, first.aiRunId, 'failed_check', failed);
    const second = await this.composeOnce(input, { failure: failed, reply: first.text });
    const failedAgain = second.kind === 'reply' && (await this.factCheckFailure(input, second));
    // A script mix-up alone is not worth a hand-over: the reply is true, only the script is off.
    if (second.kind !== 'reply' || !failedAgain || failedAgain === 'script') return second;
    await this.runs.setOutcome(input.storeId, second.aiRunId, 'failed_check', failedAgain);
    return { kind: 'handover', reason: 'out_of_scope' };
  }

  // A reply a person reads first, written with the read-only tools. One failing the fact check is
  // dropped; the team still has the chat.
  async draftReply(input: ComposeInput, suggestion: Suggestion) {
    const drafted = await this.composeOnce(input, undefined, undefined, suggestion);
    if (drafted.kind !== 'reply') return undefined;
    const failed = await this.factCheckFailure(input, drafted);
    if (!failed) return { text: drafted.text, aiRunId: drafted.aiRunId };
    await this.runs.setOutcome(input.storeId, drafted.aiRunId, 'failed_check', failed);
    return undefined;
  }

  // The same card the AI sends, for a person to send from the reply box.
  async productCard(storeId: string, productId: string): Promise<ProductCard> {
    const result = await this.tools.productCard(storeId, {
      productId,
      variantId: null,
      photoId: null,
      withoutPhoto: null,
    });
    // With no size or photo asked for, a product the chat may show always gives a card.
    const [card] = await this.cards(storeId, [{ tool: CARD_TOOL, result }]);
    return card!;
  }

  private async factCheckFailure(
    input: ComposeInput,
    composed: Extract<ComposedReply, { kind: 'reply' }>,
  ): Promise<FactCheckFailure | false> {
    const shop = await this.stores.settings(input.storeId);
    const checked = checkReplyFacts(
      composed.text,
      composed.toolResults,
      {
        phone: shop.phone,
        linkBaseUrl: loadEnv().SHORT_LINK_BASE_URL,
        earlierCustomerTexts: composed.earlierCustomerTexts,
        offerQuotes: composed.offerQuotes,
        matchCustomerScript: input.rules.replyLanguage === 'match_customer',
        photoSent: composed.cards.some(({ image, element }) => image || element?.imageObjectKey),
      },
      input.customerTexts,
    );
    return !checked.isSafe && checked.failure;
  }

  // Reads the chat and the products it already points to. The caller may start it while the
  // hand-over check is still running; the search that costs an AI call waits for the verdict.
  async prepare(input: ComposeInput): Promise<PreparedReply> {
    const results: ToolResult[] = [];
    // A practice question has no saved conversation, so the question itself is the whole history.
    const [replyHistory, products, deliveryZones] = await Promise.all([
      input.chat
        ? this.inbox.replyHistory(input.storeId, input.chat.conversationId, REPLY_HISTORY_LENGTH)
        : undefined,
      this.gatherProducts(input, results),
      this.tools.deliveryZones(input.storeId),
    ]);
    if (deliveryZones.length)
      results.push({ tool: 'delivery_zones', result: { zones: deliveryZones } });
    const history = withoutAttacks(replyHistory, input.chat);
    return { results, history, deliveryZones, ...products };
  }

  private async composeOnce(
    input: ComposeInput,
    rejected?: { failure: FactCheckFailure; reply: string },
    prepared = this.prepare(input),
    suggestion?: Suggestion,
  ): Promise<ComposedReply> {
    const { storeId } = input;
    const signal = AbortSignal.timeout(REPLY_BUDGET_MS);
    const ready = await prepared;
    // The model's tool rounds add to the list, so a retry must not see the first try's results.
    const results = [...ready.results];
    const { scoped, ad, inChat, history, deliveryZones } = ready;
    const candidates = await this.productCandidates(scoped);
    if (candidates) results.push(candidates);
    const context = await this.context({ input, history, inChat, candidates, ad, deliveryZones });
    const mode = replyMode(input, ready, suggestion);
    let transcript = rejectedBlock(rejected) + mode.opening;
    for (let round = 1; round <= MAX_REPLY_ROUNDS; round += 1) {
      const attempt = await this.ai.run(storeId, {
        tier: 'reply',
        purpose: mode.purpose,
        prompt: mode.prompt,
        input: roundInput(context, transcript, round),
        output: chatReplyOutputSchema,
        tools: round === MAX_REPLY_ROUNDS ? undefined : mode.tools,
        signal,
        subject: input.chat && { type: 'conversation', id: input.chat.conversationId },
      });
      switch (attempt.kind) {
        case 'output':
          return this.composedReply(storeId, results, history, attempt);
        case 'failure':
          return unavailableReply(attempt.code);
      }
      const calls = attempt.toolCalls.filter(({ name }) => mode.allows(name));
      const outcome = await this.answerToolCalls(scoped, calls, results);
      if ('handover' in outcome)
        return { kind: 'handover', reason: outcome.handover, summary: outcome.summary };
      if (outcome.payment)
        return this.composedReply(storeId, [outcome.payment.entry], history, {
          aiRunId: attempt.aiRunId,
          output: { reply: outcome.payment.text },
        });
      transcript += `\n<tool_results untrusted="true" round="${round}">${JSON.stringify(outcome.answered)}</tool_results>`;
    }
    return { kind: 'handover', reason: 'out_of_scope' };
  }

  private async composedReply(
    storeId: string,
    results: ToolResult[],
    history: PreparedReply['history'],
    attempt: { output: { reply: string }; aiRunId: string },
  ): Promise<ComposedReply> {
    const offerQuotes = results.flatMap(({ quote }) => (quote ? [quote] : []));
    return {
      kind: 'reply',
      text: attempt.output.reply,
      aiRunId: attempt.aiRunId,
      cards: await this.cards(storeId, results),
      toolResults: results.map(({ result }) => result),
      toolNames: results.map(({ tool }) => tool),
      offerQuotes,
      earlierCustomerTexts: customerLines(history),
      sources: withShownProducts(
        sourcesOf(results, attempt.output.reply, offerQuotes),
        shownProductIds(results, attempt.output.reply),
      ),
    };
  }

  // The ad's products and the products shown earlier, in the order the prompt lists them.
  // `scoped` is the input the tools run with: inside the ad's products while it has any.
  private async gatherProducts(input: ComposeInput, results: ToolResult[]) {
    const ad = await this.adContext(input);
    if (ad) results.push(ad.result);
    const scoped: ComposeInput = ad?.productIds.length
      ? { ...input, adProductIds: ad.productIds }
      : input;
    const inChat = input.chat ? await this.readProductsInChat(scoped, input.chat) : undefined;
    if (inChat) results.push(inChat);
    return { scoped, ad, inChat };
  }

  private async cards(storeId: string, results: ToolResult[]): Promise<ProductCard[]> {
    const cards: ProductCard[] = [];
    for (const { tool, result } of results) {
      if (tool !== CARD_TOOL || !('cardText' in result)) continue;
      const { productId, photoFileId, cardVariantId } = result as {
        productId?: string;
        photoFileId?: string | null;
        cardVariantId?: string;
      };
      const image =
        productId && photoFileId
          ? await this.products.chatPhotoFile(storeId, productId, photoFileId)
          : undefined;
      const element = productId
        ? await this.cardElement(storeId, productId, cardVariantId, image?.objectKey)
        : undefined;
      cards.push({ text: String(result.cardText), image, element });
    }
    return cards;
  }

  // The price line and buttons come from the product again, never from the model's words.
  private async cardElement(
    storeId: string,
    productId: string,
    onlyVariantId: string | undefined,
    imageObjectKey: string | undefined,
  ) {
    const [product, settings] = await Promise.all([
      this.products.getForChat(storeId, productId),
      this.stores.settings(storeId),
    ]);
    return describeProductCard(product, {
      onlyVariantId,
      imageObjectKey,
      buttonSettings: settings.productCardButtons,
    });
  }

  private async answerToolCalls(
    input: ComposeInput,
    calls: readonly { name: string; argumentsJson: string }[],
    results: ToolResult[],
  ): Promise<
    | { handover: Reason; summary?: string }
    | {
        answered: { name: string; result: object }[];
        payment?: { entry: ToolResult; text: string };
      }
  > {
    const answered: { name: string; result: object }[] = [];
    for (const call of calls) {
      const refusal = refuseToolCall(input.rules, call, results);
      if (refusal?.kind === 'handover') return { handover: refusal.reason };
      const { result, quote } =
        (refusal ? { result: refusal.result } : undefined) ??
        (isUnconfirmed(call, input.customerTexts, results)
          ? { result: { error: 'CONFIRMATION_NOT_GIVEN' } }
          : await this.tools.run(
              {
                ...input,
                suggestAddOns: input.rules.suggestAddOns,
                paymentLinkAuthorized: paymentLinkAuthorized(
                  call,
                  input.customerTexts.at(-1),
                  results,
                ),
              },
              call.name,
              call.argumentsJson,
            ));
      const handover = toolHandover(call.name, result);
      if (handover) return handover;
      const entry = { tool: call.name, result, quote };
      results.push(entry);
      answered.push({ name: call.name, result });
      const text = paymentLinkReply(
        entry,
        input.rules.replyLanguage,
        input.customerTexts.slice(-1),
      );
      if (text) return { answered, payment: { entry, text } };
    }
    return { answered };
  }

  // The ad or post this chat started from, with what it sells read again now. Null when the chat
  // did not start from one, or the ad is more than a day old. Products come only from the link
  // the owner saved for it, never from a guess.
  private async adContext(
    input: ComposeInput,
  ): Promise<{ productIds: string[]; result: ToolResult } | undefined> {
    if (!input.chat) return undefined;
    const referral = await this.inbox.referralOf(input.storeId, input.chat.conversationId);
    if (!referral || !isAdContextFresh(referral.referredAt, this.clock.now())) return undefined;
    const linkedIds = await this.adLinks.productIdsFor(input.storeId, referral);
    // No saved link: the ad's own title still names its product when it matches exactly one.
    const productIds = (
      linkedIds.length || !referral.title
        ? linkedIds
        : await this.tools.productNamedBy(input, referral.title)
    ).slice(0, AD_PRODUCT_LIMIT);
    const products = await this.tools.adProducts(input, productIds);
    return {
      // A linked product that is no longer offered drops out here, so search cannot reach it.
      productIds: products.flatMap((product) =>
        'productId' in product ? [String(product.productId)] : [],
      ),
      result: { tool: AD_PRODUCTS_TOOL, result: adProducts(products) },
    };
  }

  // Search the customer's own words first, so the model starts with likely products.
  private async productCandidates(input: ComposeInput): Promise<ToolResult | undefined> {
    const photo = photoQuery(input.customerTexts);
    if (photo) return { tool: MATCH_PHOTO_TOOL, result: await this.tools.matchPhoto(input, photo) };
    const query = input.customerTexts.join(' ').slice(0, 100).trim();
    if (query.length < 3) return undefined;
    const { result } = await this.tools.run(input, 'search_products', JSON.stringify({ query }));
    return { tool: 'search_products', result };
  }

  // Read again now, so a price or stock count is never an old one from the earlier message.
  private async readProductsInChat(
    input: ComposeInput,
    chat: { conversationId: string },
  ): Promise<ToolResult | undefined> {
    const products: object[] = [];
    // All of this customer's chats, not only this one: a customer who comes back on another
    // channel after a merge still means the product they were shown.
    const shown = await this.inbox.shownProductHistory(
      input.storeId,
      chat.conversationId,
      HISTORY_LENGTH,
    );
    for (const productId of recentlyShownProductIds(shown)) {
      const { result: product } = await this.tools.run(
        input,
        getProductTool.name,
        JSON.stringify({ productId }),
      );
      if (!('error' in product)) products.push(product);
    }
    return products.length
      ? { tool: PRODUCTS_IN_CHAT_TOOL, result: productsInChat(products) }
      : undefined;
  }

  // Stable parts first so the provider's prompt cache can reuse them.
  private async context({
    input,
    history,
    inChat,
    candidates,
    ad,
    deliveryZones,
  }: {
    input: ComposeInput;
    history: readonly HistoryMessage[] | undefined;
    inChat: ToolResult | undefined;
    candidates: ToolResult | undefined;
    ad: { result: ToolResult } | undefined;
    deliveryZones: CompactDeliveryZone[];
  }) {
    const shop = await this.stores.settings(input.storeId);
    const memory = await this.memory.contextFor(input.storeId, input.contactId);
    const conversation: ConversationEntry[] = history
      ? conversationEntries(history)
      : input.customerTexts.map((text) => ({ from: 'customer', text: shorten(text) }));
    return [
      shopBlock(shop, deliveryZones),
      shopRulesBlock(input.rules),
      ...(memory ? [`<customer_memory untrusted="true">${memory}</customer_memory>`] : []),
      ...conversationBlocks(windowConversation(conversation, input.customerTexts)),
      ...(input.chat?.photoNotOpened ? [photoNotOpenedBlock] : []),
      ...(inChat
        ? [`<products_in_this_chat>${JSON.stringify(inChat.result)}</products_in_this_chat>`]
        : []),
      ...(ad ? [`<ad_products>${JSON.stringify(ad.result.result)}</ad_products>`] : []),
      `<product_candidates>${JSON.stringify(candidates?.result ?? { products: [] })}</product_candidates>`,
    ].join('\n');
  }
}

// The photo's words and the shopper's caption, kept whole: a caption like "red ta" narrows the match.
function photoQuery(texts: string[]): string | undefined {
  const parts = texts.map((text) => photoSearchText(text) ?? text);
  return texts.some((text) => photoSearchText(text) !== undefined)
    ? parts.join(' ').slice(0, PHOTO_QUERY_LENGTH)
    : undefined;
}

function unavailableReply(code: string): ComposedReply {
  return code === 'AI_STORE_BUSY'
    ? { kind: 'busy' }
    : { kind: 'handover', reason: 'ai_unavailable' };
}
