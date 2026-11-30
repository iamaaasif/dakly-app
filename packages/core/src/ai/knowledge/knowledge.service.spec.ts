import { describe, expect, it } from 'vitest';

import type { DaklyEvent } from '@dakly/contracts/events/dakly-event';
import type { FileStorageDriver } from '@dakly/providers/file-storage/file-storage-driver';

import type { StoreTransaction } from '../../platform/database/store-transaction';
import type { OutboxService } from '../../platform/outbox/outbox.service';
import type { KnowledgeItem, KnowledgeRepository } from './knowledge.repository';
import { KnowledgeService } from './knowledge.service';

const storeId = 'dffb765b-69e5-46fc-8adc-886147a476ec';
const itemId = '8aa450d6-bf5b-4aef-945b-2777caff81e9';
const userId = '5a8a9833-9c06-4bcb-9ad8-51b1a16258e1';
const actor = { kind: 'user', userId } as const;
const now = new Date('2026-11-18T16:00:00Z');

describe('KnowledgeService', () => {
  it('returns a processing item and schedules indexing with no shop text in the event', async () => {
    const { service, events } = fixture();

    await expect(
      service.create(storeId, actor, { kind: 'policy', answer: 'ঢাকায় ৬০ টাকা।' }),
    ).resolves.toMatchObject({ id: itemId, status: 'processing', answer: 'ঢাকায় ৬০ টাকা।' });
    expect(events).toEqual([
      {
        type: 'knowledge.index_requested',
        storeId,
        occurredAt: now.toISOString(),
        payload: { knowledgeItemId: itemId },
      },
    ]);
  });

  it('issues a signed upload for a new tenant-owned pending file', async () => {
    const { service, files } = fixture();
    const result = await service.requestUpload(storeId, actor, {
      contentType: 'application/pdf',
      sizeBytes: 500,
    });
    const key = `stores/${storeId}/knowledge/${result.fileId}`;
    expect(result.uploadUrl).toBe(`https://files.test/${key}`);
    expect(files).toEqual([
      {
        id: result.fileId,
        objectKey: key,
        contentType: 'application/pdf',
        sizeBytes: 500,
        uploadedByUserId: userId,
        createdAt: now,
      },
    ]);
  });

  it('explains a failed item in the shop response', async () => {
    const { service } = fixture();
    await expect(service.view(storeId, itemId)).resolves.toMatchObject({
      status: 'failed',
      failureReason:
        'Dakly could not prepare this item for AI answers. Check the text or choose another file and save again.',
    });
  });

  it('names the reason a scanned PDF could not be read', async () => {
    const { service } = fixture(0, 'knowledge_file_scan_unreadable');
    const item = await service.view(storeId, itemId);
    expect(item.failureReason).toContain('scanned PDF');
    expect(item).not.toHaveProperty('fileRejectReason');
  });

  it('rejects a missing knowledge file before creating an item', async () => {
    const { service, events } = fixture();

    await expect(
      service.create(storeId, actor, { kind: 'file', fileId: itemId }),
    ).rejects.toMatchObject({ code: 'KNOWLEDGE_FILE_NOT_FOUND' });
    expect(events).toEqual([]);
  });

  describe('importCsv', () => {
    const header = 'title,question,answer,keywords\n';

    it('adds good rows, reports bad ones and queues one index job each', async () => {
      const { service, events, created } = fixture();
      const csv = `${header}ডেলিভারি,ঢাকায় চার্জ কত?,ঢাকায় ৬০ টাকা।,"চার্জ, delivery"\n,,answer only,\nশিরোনাম,প্রশ্ন,উত্তর,\n`;

      await expect(service.importCsv(storeId, actor, { csv })).resolves.toEqual({
        createdCount: 2,
        errors: [{ row: 3, column: 'question', message: expect.stringContaining('question') }],
      });
      expect(created).toMatchObject([
        { question: 'ঢাকায় চার্জ কত?', answer: 'ঢাকায় ৬০ টাকা।', keywords: ['চার্জ', 'delivery'] },
        { question: 'প্রশ্ন', answer: 'উত্তর', keywords: [] },
      ]);
      expect(events).toHaveLength(2);
    });

    it('reads a file with a byte order mark the same as one without', async () => {
      const { service, created } = fixture();
      await service.importCsv(storeId, actor, {
        csv: `\uFEFFquestion,answer\nকবে পাব?,দুই দিনে।\n`,
      });
      expect(created).toMatchObject([{ question: 'কবে পাব?', answer: 'দুই দিনে।' }]);
    });

    it('adds nothing when the shop is at its limit', async () => {
      const { service, created } = fixture(499);
      await expect(
        service.importCsv(storeId, actor, { csv: 'question,answer\na,b\nc,d\n' }),
      ).rejects.toMatchObject({ code: 'KNOWLEDGE_LIMIT_REACHED' });
      expect(created).toEqual([]);
    });

    it.each([
      ['no question column', 'answer\nx\n', 'KNOWLEDGE_CSV_COLUMNS_MISSING'],
      ['no rows', 'question,answer\n\n', 'KNOWLEDGE_CSV_EMPTY'],
      ['too many rows', `question,answer\n${'q,a\n'.repeat(201)}`, 'KNOWLEDGE_CSV_TOO_MANY_ROWS'],
      ['a stray quote', 'question,answer\nq"x,a\n', 'IMPORT_FILE_UNREADABLE'],
    ])('refuses a file with %s', async (_name, csv, code) => {
      const { service } = fixture();
      await expect(service.importCsv(storeId, actor, { csv })).rejects.toMatchObject({ code });
    });
  });
});

function fixture(existingCount = 0, fileRejectReason?: string) {
  const created: { question: string; answer: string }[] = [];
  const events: DaklyEvent[] = [];
  const files: object[] = [];
  const repository = {
    async create(
      _storeId: string,
      _userId: string,
      input: { answer: string },
    ): Promise<KnowledgeItem> {
      return {
        id: itemId,
        kind: 'policy',
        answer: input.answer,
        fileId: null,
        status: 'processing',
        factsCount: 0,
        createdAt: now,
        updatedAt: now,
      };
    },
    async count() {
      return existingCount;
    },
    async createAnswers(
      _storeId: string,
      _userId: string,
      answers: { question: string; answer: string }[],
    ): Promise<KnowledgeItem[]> {
      created.push(...answers);
      return answers.map((answer, index) => ({
        id: `00000000-0000-4000-8000-00000000000${index}`,
        kind: 'policy',
        answer: answer.answer,
        fileId: null,
        status: 'processing',
        factsCount: 0,
        createdAt: now,
        updatedAt: now,
      })) as KnowledgeItem[];
    },
    async createFile(_storeId: string, file: object) {
      files.push(file);
    },
    async find(): Promise<KnowledgeItem> {
      return {
        ...(fileRejectReason && { fileRejectReason }),
        id: itemId,
        kind: 'policy',
        answer: 'ঢাকায় ৬০ টাকা।',
        fileId: null,
        status: 'failed',
        factsCount: 0,
        createdAt: now,
        updatedAt: now,
      };
    },
    async findFile() {
      return undefined;
    },
  } as KnowledgeRepository;
  const outbox = {
    async publish(event: DaklyEvent) {
      events.push(event);
    },
  } as OutboxService;
  const transaction = {
    run: <T>(_storeId: string, work: () => Promise<T>) => work(),
  } as StoreTransaction;
  const service = new KnowledgeService(repository, outbox, transaction, { now: () => now }, {
    createUploadUrl: (key: string) => `https://files.test/${key}`,
  } as FileStorageDriver);
  return { service, events, files, created };
}
