import { Inject, Injectable } from '@nestjs/common';

import type {
  ChangeKnowledgeItemInput,
  CreateKnowledgeItemInput,
  ImportKnowledgeCsvInput,
  KnowledgeCsvImportResponse,
  KnowledgeItemListResponse,
  KnowledgeItemResponse,
  KnowledgeUploadInput,
  KnowledgeUploadResponse,
  ListKnowledgeItemsQuery,
} from '@dakly/contracts/knowledge';
import { knowledgeItemLimit } from '@dakly/contracts/knowledge';
import type { FileStorageDriver } from '@dakly/providers/file-storage/file-storage-driver';

import { Clock } from '../../platform/clock';
import { newId } from '../../platform/database/new-id';
import { StoreTransaction } from '../../platform/database/store-transaction';
import { FILE_STORAGE_DRIVER } from '../../platform/file-storage/file-storage.provider';
import { OutboxService } from '../../platform/outbox/outbox.service';
import { readKnowledgeCsv } from './knowledge-csv-rows';
import { knowledgeError } from './knowledge.errors';
import {
  KnowledgeRepository,
  type KnowledgeItem,
  type KnowledgeListItem,
} from './knowledge.repository';

type UserActor = { kind: 'user'; userId: string };

@Injectable()
export class KnowledgeService {
  constructor(
    @Inject(KnowledgeRepository) private readonly repository: KnowledgeRepository,
    @Inject(OutboxService) private readonly outbox: OutboxService,
    @Inject(StoreTransaction) private readonly transaction: StoreTransaction,
    @Inject(Clock) private readonly clock: Clock,
    @Inject(FILE_STORAGE_DRIVER) private readonly storage: FileStorageDriver,
  ) {}

  async requestUpload(
    storeId: string,
    actor: UserActor,
    input: KnowledgeUploadInput,
  ): Promise<KnowledgeUploadResponse> {
    const fileId = newId();
    const objectKey = `stores/${storeId}/knowledge/${fileId}`;
    const uploadUrl = this.storage.createUploadUrl(objectKey, 300, input);
    await this.repository.createFile(storeId, {
      ...input,
      id: fileId,
      objectKey,
      uploadedByUserId: actor.userId,
      createdAt: this.clock.now(),
    });
    return { fileId, uploadUrl };
  }

  create(
    storeId: string,
    actor: UserActor,
    input: CreateKnowledgeItemInput,
  ): Promise<KnowledgeItemResponse> {
    return this.transaction.run(storeId, async () => {
      await this.requireRoom(storeId, 1);
      const file = input.kind === 'file' ? await this.requireFile(storeId, input.fileId) : null;
      const now = this.clock.now();
      const item = await this.repository.create(storeId, actor.userId, input, now);
      await this.requestIndex(storeId, item);
      return toResponse({ ...item, fileName: file?.fileName ?? null, fileRejectReason: null });
    });
  }

  // Rows with a problem are reported and skipped; the good rows are added. A file whose header or
  // size is wrong is refused whole.
  async importCsv(
    storeId: string,
    actor: UserActor,
    input: ImportKnowledgeCsvInput,
  ): Promise<KnowledgeCsvImportResponse> {
    const { answers, errors } = readKnowledgeCsv(input.csv.replace(/^\uFEFF/, ''));
    if (!answers.length) return { createdCount: 0, errors };
    return this.transaction.run(storeId, async () => {
      await this.requireRoom(storeId, answers.length);
      const items = await this.repository.createAnswers(
        storeId,
        actor.userId,
        answers.map(({ value }) => value),
        this.clock.now(),
      );
      for (const item of items) await this.requestIndex(storeId, item);
      return { createdCount: items.length, errors };
    });
  }

  async list(storeId: string, query: ListKnowledgeItemsQuery): Promise<KnowledgeItemListResponse> {
    const rows = await this.repository.list(storeId, query);
    const page = rows.slice(0, query.limit);
    return {
      items: page.map(toResponse),
      nextCursor: rows.length > query.limit ? (page.at(-1)?.id ?? null) : null,
    };
  }

  async view(storeId: string, itemId: string): Promise<KnowledgeItemResponse> {
    const item = await this.repository.find(storeId, itemId);
    if (!item) throw knowledgeError('KNOWLEDGE_ITEM_NOT_FOUND');
    return toResponse(item);
  }

  change(
    storeId: string,
    itemId: string,
    input: ChangeKnowledgeItemInput,
    _actor: UserActor,
  ): Promise<KnowledgeItemResponse> {
    return this.transaction.run(storeId, async () => {
      const file = 'fileId' in input ? await this.requireFile(storeId, input.fileId) : null;
      const now = this.clock.now();
      const item = await this.repository.change(storeId, itemId, input, now);
      if (!item) throw knowledgeError('KNOWLEDGE_ITEM_NOT_FOUND');
      await this.requestIndex(storeId, item);
      return toResponse({ ...item, fileName: file?.fileName ?? null, fileRejectReason: null });
    });
  }

  async remove(storeId: string, itemId: string, _actor: UserActor): Promise<void> {
    if (!(await this.repository.remove(storeId, itemId))) {
      throw knowledgeError('KNOWLEDGE_ITEM_NOT_FOUND');
    }
  }

  private async requireRoom(storeId: string, adding: number): Promise<void> {
    if ((await this.repository.count(storeId)) + adding > knowledgeItemLimit)
      throw knowledgeError('KNOWLEDGE_LIMIT_REACHED');
  }

  private async requireFile(storeId: string, fileId: string) {
    const file = await this.repository.findFile(storeId, fileId);
    if (!file || file.status === 'rejected') throw knowledgeError('KNOWLEDGE_FILE_NOT_FOUND');
    return file;
  }

  private requestIndex(storeId: string, item: KnowledgeItem): Promise<void> {
    return this.outbox.publish({
      type: 'knowledge.index_requested',
      storeId,
      // The event time is the stored revision, including edits in the same clock tick.
      occurredAt: item.updatedAt.toISOString(),
      payload: { knowledgeItemId: item.id },
    });
  }
}

function toResponse({ fileRejectReason, ...item }: KnowledgeListItem): KnowledgeItemResponse {
  return {
    ...item,
    failureReason: item.status === 'failed' ? failureReason(item.kind, fileRejectReason) : null,
    createdAt: item.createdAt.toISOString(),
    updatedAt: item.updatedAt.toISOString(),
  };
}

const fileFailureReasons: Record<string, string> = {
  knowledge_file_infected: 'This file did not pass the safety scan. Choose another file.',
  knowledge_file_scan_page_limit:
    'This PDF is a scan with more than 20 pages, which is too long for Dakly to read. Split it into shorter files and upload them again.',
  knowledge_file_scan_unreadable:
    'Dakly could not read any text in this scanned PDF. Upload a clearer scan, or add the answers by typing them.',
  knowledge_file_scan_unavailable:
    'Dakly could not read this scanned PDF right now. Save it again in a few minutes, or add the answers by typing them.',
  knowledge_file_page_limit:
    'This PDF has more than 100 pages. Split it into shorter files and upload them again.',
  knowledge_file_text_limit:
    'This file has too much text. Split it into shorter files and upload them again.',
  knowledge_file_size_limit: 'This file is larger than 10 MB. Upload a smaller file.',
  knowledge_file_empty: 'Dakly found no text in this file. Choose another file and save again.',
};

function failureReason(kind: KnowledgeListItem['kind'], fileReason: string | null): string {
  const fileMessage = fileReason ? fileFailureReasons[fileReason] : undefined;
  if (fileMessage) return fileMessage;
  return kind === 'url'
    ? 'Dakly could not read this page. Check that the link opens without signing in, then add it again.'
    : 'Dakly could not prepare this item for AI answers. Check the text or choose another file and save again.';
}
