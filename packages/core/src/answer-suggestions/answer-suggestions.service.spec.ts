import { describe, expect, it } from 'vitest';

import type { AiService } from '../ai/ai.service';
import type { TaughtAnswersService } from '../ai/taught-answers.service';
import type { AuditService } from '../audit/audit.service';
import type { InboxService } from '../messaging/inbox.service';
import type { Clock } from '../platform/clock';
import type { StoreTransaction } from '../platform/database/store-transaction';
import type { AnswerSuggestionsRepository } from './answer-suggestions.repository';
import { AnswerSuggestionsService } from './answer-suggestions.service';

type Drafted = { question: string; answer: string; keywords: string[] };
type Settled = { id: string; staffMessageId: string; drafted?: Drafted };

function fixture(options: {
  reply?: { replyText: string; customerTexts: string[] };
  waiting?: boolean;
  pending?: number;
  model?: { suggestion: Drafted | null } | 'unavailable';
}) {
  const { waiting = true, pending = 0, model = { suggestion: null } } = options;
  const settled: Settled[] = [];
  const modelInputs: string[] = [];
  const repository = {
    findWaiting: () => Promise.resolve(waiting ? { id: 'row' } : undefined),
    pendingCount: () => Promise.resolve(pending),
    settle: (_s: string, id: string, result: Omit<Settled, 'id'>) => {
      settled.push({ id, ...result });
      return Promise.resolve(true);
    },
    openWaiting: () => Promise.resolve(),
  } as unknown as AnswerSuggestionsRepository;
  const inbox = {
    staffReplyContext: () =>
      Promise.resolve(options.reply && { conversationId: 'chat', ...options.reply }),
  } as unknown as InboxService;
  const ai = {
    run: (_s: string, request: { input: string }) => {
      modelInputs.push(request.input);
      return Promise.resolve(
        model === 'unavailable'
          ? { kind: 'failure', code: 'AI_PAUSED' }
          : { kind: 'output', output: model, aiRunId: 'run' },
      );
    },
  } as unknown as AiService;
  const service = new AnswerSuggestionsService(
    repository,
    ai,
    inbox,
    {} as TaughtAnswersService,
    {} as StoreTransaction,
    {} as AuditService,
    {} as Clock,
  );
  return { service, settled, modelInputs };
}

const exchange: Drafted = {
  question: 'Exchange kora jabe?',
  answer: 'জি, ব্যবহার না করলে সাত দিনের মধ্যে এক্সচেঞ্জ করা যায়।',
  keywords: ['exchange', 'এক্সচেঞ্জ'],
};

describe('AnswerSuggestionsService.draftFromStaffReply', () => {
  it('keeps a general answer for the owner to review', async () => {
    const { service, settled } = fixture({
      reply: {
        replyText: 'জি আপা, ব্যবহার না করলে ৭ দিনের মধ্যে এক্সচেঞ্জ করা যায়',
        customerTexts: ['bhai exchange kora jabe?'],
      },
      model: { suggestion: exchange },
    });
    await service.draftFromStaffReply('store', 'message');
    expect(settled).toEqual([{ id: 'row', staffMessageId: 'message', drafted: exchange }]);
  });

  it('keeps nothing when the draft holds a price, even if the model let it through', async () => {
    const { service, settled } = fixture({
      reply: {
        replyText: 'ঢাকায় ডেলিভারি চার্জ ৬০ টাকা, ২ দিনে পাবেন',
        customerTexts: ['Dhaka te delivery charge koto?'],
      },
      model: {
        suggestion: {
          question: 'Dhaka te delivery charge koto?',
          answer: 'ঢাকায় ডেলিভারি চার্জ ৬০ টাকা',
          keywords: ['delivery'],
        },
      },
    });
    await service.draftFromStaffReply('store', 'message');
    expect(settled).toEqual([{ id: 'row', staffMessageId: 'message', drafted: undefined }]);
  });

  it('keeps nothing when the model finds nothing general to learn', async () => {
    const { service, settled } = fixture({
      reply: { replyText: 'আপনার পার্সেল আজ রওনা হয়েছে আপা', customerTexts: ['parcel kothay?'] },
      model: { suggestion: null },
    });
    await service.draftFromStaffReply('store', 'message');
    expect(settled).toEqual([{ id: 'row', staffMessageId: 'message', drafted: undefined }]);
  });

  it('skips a reply too short to hold a fact without calling the model', async () => {
    const { service, settled, modelInputs } = fixture({
      reply: { replyText: 'ok bhai', customerTexts: ['pic ase?'] },
    });
    await service.draftFromStaffReply('store', 'message');
    expect(modelInputs).toEqual([]);
    expect(settled).toHaveLength(1);
    expect(settled[0]?.drafted).toBeUndefined();
  });

  it.each([
    ['a phone number', 'Apni 01712345678 e call korun, sokal 10 ta theke raat 8 ta porjonto.'],
    ['stock', 'Ji bhai M size stock e ache, ekhon order dile kal pathiye dibo.'],
    ['a price', 'আপা শাড়িটার দাম ১২০০ টাকা, ডেলিভারি আলাদা।'],
  ])('skips a reply with %s without calling the model', async (_name, replyText) => {
    const { service, settled, modelInputs } = fixture({
      reply: { replyText, customerTexts: ['ei bishoy e jante chai'] },
      model: { suggestion: exchange },
    });
    await service.draftFromStaffReply('store', 'message');
    expect(modelInputs).toEqual([]);
    expect(settled).toEqual([{ id: 'row', staffMessageId: 'message', drafted: undefined }]);
  });

  it('leaves the chat waiting when the AI is unavailable', async () => {
    const { service, settled } = fixture({
      reply: { replyText: 'জি, সাত দিনের মধ্যে এক্সচেঞ্জ করা যায়', customerTexts: ['exchange?'] },
      model: 'unavailable',
    });
    await service.draftFromStaffReply('store', 'message');
    expect(settled).toEqual([]);
  });

  it('does nothing when the AI never handed this chat over', async () => {
    const { service, settled, modelInputs } = fixture({
      reply: { replyText: 'জি, সাত দিনের মধ্যে এক্সচেঞ্জ করা যায়', customerTexts: ['exchange?'] },
      waiting: false,
    });
    await service.draftFromStaffReply('store', 'message');
    expect(modelInputs).toEqual([]);
    expect(settled).toEqual([]);
  });

  it('stops drafting while thirty suggestions wait for the owner', async () => {
    const { service, settled, modelInputs } = fixture({
      reply: { replyText: 'জি, সাত দিনের মধ্যে এক্সচেঞ্জ করা যায়', customerTexts: ['exchange?'] },
      pending: 30,
    });
    await service.draftFromStaffReply('store', 'message');
    expect(modelInputs).toEqual([]);
    expect(settled).toEqual([]);
  });
});

describe('AnswerSuggestionsService.openForHandover', () => {
  it.each([
    ['out_of_scope', 1],
    ['complaint', 0],
    ['discount', 0],
  ] as const)('%s opens %i rows', async (reason, opened) => {
    let count = 0;
    const repository = {
      openWaiting: () => {
        count += 1;
        return Promise.resolve();
      },
    } as unknown as AnswerSuggestionsRepository;
    const service = new AnswerSuggestionsService(
      repository,
      {} as AiService,
      {} as InboxService,
      {} as TaughtAnswersService,
      {} as StoreTransaction,
      {} as AuditService,
      {} as Clock,
    );
    await service.openForHandover('store', 'chat', reason);
    expect(count).toBe(opened);
  });
});
