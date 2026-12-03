import { Inject, Injectable } from '@nestjs/common';
import { z } from 'zod';

import {
  type AssistantProductChange,
  assistantProductDraftSchema,
  assistantProductReviewSchema,
  type AskDaklyAnswer,
  type AskDaklyConversationAnswer,
  type AskDaklyRequest,
  type AssistantHistoryPage,
  type AssistantHistoryQuery,
  type AssistantSavedMessage,
  type AssistantThread,
} from '@dakly/contracts/assistant';
import type { PermissionArea, StoreAccess } from '@dakly/contracts/team';

import { Clock } from '../platform/clock';
import { newId } from '../platform/database/new-id';
import { DAY_MS } from '../platform/time';
import { TeamService } from '../team/team.service';
import { AssistantHistoryRepository } from './assistant-history.repository';
import { assistantError } from './assistant.errors';
import { AssistantService } from './assistant.service';

const HISTORY_DAYS = 90;
const CONTEXT_TURNS = 6;
const metadataSchema = z.object({
  sources: z.array(z.string()),
  productDraft: z.unknown().optional(),
  productReview: z.unknown().optional(),
});
const sourceAccess = new Map<string, { area: PermissionArea; level: 'view' | 'edit' }>([
  ['Orders', { area: 'orders', level: 'view' }],
  ['Marketing results', { area: 'analytics', level: 'view' }],
  ['Customers', { area: 'customers', level: 'view' }],
  ['Your products', { area: 'products', level: 'edit' }],
]);
type Member = { userId: string; access: StoreAccess };
type Entry = Awaited<ReturnType<AssistantHistoryRepository['entries']>>[number];

@Injectable()
export class AssistantHistoryService {
  constructor(
    @Inject(AssistantHistoryRepository) private readonly repository: AssistantHistoryRepository,
    @Inject(AssistantService) private readonly assistant: AssistantService,
    @Inject(TeamService) private readonly team: TeamService,
    @Inject(Clock) private readonly clock: Clock,
  ) {}

  async ask(
    storeId: string,
    member: Member,
    request: AskDaklyRequest,
  ): Promise<AskDaklyConversationAnswer> {
    const { question } = request;
    const threadId = request.threadId ?? newId();
    const context = request.threadId
      ? await this.context(storeId, member, request.threadId)
      : { history: request.history, sources: [] };
    const sources = new Set(context.sources);
    // The model call finishes before the transaction that saves the two turns starts.
    const answer = await this.assistant.ask(
      storeId,
      member.access,
      { question, history: context.history },
      (labels) => {
        for (const label of labels) sources.add(label);
      },
    );
    for (const source of answerSources(answer)) sources.add(source);
    await this.repository.append(storeId, member.userId, {
      threadId,
      question,
      answer: answer.text,
      sources: [...sources],
      productDraft: answer.kind === 'product_draft' ? answer.draft : undefined,
      productReview:
        answer.kind === 'product_change' ? snapshotProductReview(answer.change) : undefined,
      unanswered: answer.kind === 'cannot_answer',
      createdAt: this.clock.now(),
    });
    return { ...answer, threadId };
  }

  async threads(
    storeId: string,
    userId: string,
    query: AssistantHistoryQuery,
  ): Promise<AssistantHistoryPage<AssistantThread>> {
    const since = this.since();
    while (await this.repository.purgeExpiredBatch(storeId, since, userId));
    const rows = await this.repository.threads(storeId, userId, since, query);
    return pageOf(
      rows.map((row) => ({ ...row, createdAt: row.createdAt.toISOString() })),
      query.limit,
    );
  }

  async messages(
    storeId: string,
    member: Member,
    threadId: string,
    query: AssistantHistoryQuery,
  ): Promise<AssistantHistoryPage<AssistantSavedMessage>> {
    const since = this.since();
    const rows = await this.repository.entries(storeId, member.userId, {
      ...query,
      threadId,
      since,
    });
    if (!rows.length) {
      const exists =
        query.cursor &&
        (await this.repository.entries(storeId, member.userId, { threadId, since, limit: 1 }))
          .length;
      if (!exists) throw assistantError('ASK_THREAD_NOT_FOUND');
    }
    const page = pageOf(
      rows.map((entry) => this.visibleMessage(member.access, entry)),
      query.limit,
    );
    return { items: page.items.reverse(), nextCursor: page.nextCursor };
  }

  async unanswered(storeId: string, userId: string, query: AssistantHistoryQuery) {
    const rows = await this.repository.unanswered(storeId, userId, this.since(), query);
    return pageOf(
      rows.map(({ id, content, createdAt }) => ({
        id,
        text: content,
        createdAt: createdAt.toISOString(),
      })),
      query.limit,
    );
  }

  async purgeExpired(storeId: string) {
    const since = this.since();
    while (await this.repository.purgeExpiredBatch(storeId, since));
  }

  private async context(storeId: string, member: Member, threadId: string) {
    const { items } = await this.messages(storeId, member, threadId, { limit: CONTEXT_TURNS });
    const visible = items.filter(({ restricted }) => !restricted);
    return {
      history: visible.map(({ role, text }) => ({ role, text })),
      sources: visible.flatMap(({ sources }) => sources),
    };
  }

  private since() {
    return new Date(this.clock.now().getTime() - HISTORY_DAYS * DAY_MS);
  }

  private visibleMessage(access: StoreAccess, entry: Entry): AssistantSavedMessage {
    const { id, role, content, dataUsed, createdAt } = entry;
    const result = { id, role, createdAt: createdAt.toISOString() };
    if (role === 'user') return { ...result, text: content, sources: [], restricted: false };
    const details = metadataSchema.safeParse(dataUsed);
    if (
      details.success &&
      details.data.sources.every((source) => this.mayReadSource(access, source))
    ) {
      return {
        ...result,
        text: content,
        sources: details.data.sources,
        restricted: false,
        ...this.visibleProductProposals(access, details.data),
      };
    }
    return {
      ...result,
      text: 'Your access to the data in this answer has changed.',
      sources: [],
      restricted: true,
    };
  }

  private visibleProductProposals(
    access: StoreAccess,
    { productDraft, productReview }: z.infer<typeof metadataSchema>,
  ) {
    if (!this.team.canAccess(access, 'products', 'edit')) return {};
    const draft = assistantProductDraftSchema.safeParse(productDraft);
    const review = assistantProductReviewSchema.safeParse(productReview);
    return {
      ...(draft.success ? { productDraft: draft.data } : {}),
      ...(review.success ? { productReview: review.data } : {}),
    };
  }

  private mayReadSource(access: StoreAccess, source: string) {
    const [name = ''] = source.split(',', 1);
    const permission = sourceAccess.get(name);
    return Boolean(permission && this.team.canAccess(access, permission.area, permission.level));
  }
}

function snapshotProductReview({ products, rows }: AssistantProductChange) {
  const productsById = new Map(products.map((product) => [product.id, product]));
  const snapshot = rows.map(({ productId, pricePoisha, stock }) => {
    const product = productsById.get(productId);
    if (!product) return undefined;
    const variant = stock === undefined ? undefined : product.variants[0];
    if (stock !== undefined && !variant) return undefined;
    return {
      productId,
      name: product.name,
      version: product.version,
      price:
        pricePoisha === undefined ? undefined : { before: product.pricePoisha, after: pricePoisha },
      stock:
        variant && stock !== undefined
          ? {
              variantId: variant.id,
              before: variant.onHand,
              reserved: variant.reserved,
              after: stock,
            }
          : undefined,
    };
  });
  return assistantProductReviewSchema.safeParse(snapshot).data;
}

function answerSources(answer: AskDaklyAnswer) {
  if (answer.kind === 'answer') return answer.sources;
  return answer.kind === 'cannot_answer' ? [] : ['Your products'];
}

function pageOf<T extends { id: string }>(rows: T[], limit: number): AssistantHistoryPage<T> {
  const items = rows.slice(0, limit);
  return { items, nextCursor: rows.length > limit ? (items.at(-1)?.id ?? null) : null };
}
