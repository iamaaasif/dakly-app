import { createHash, randomUUID } from 'node:crypto';
import { createGzip } from 'node:zlib';

import { Inject, Injectable } from '@nestjs/common';
import { z } from 'zod';

import type { FileStorageDriver } from '@dakly/providers/file-storage/file-storage-driver';

import { FILE_STORAGE_DRIVER } from '../platform/file-storage/file-storage.provider';
import { ErasedContactFilesService } from './erased-contact-files.service';
import {
  type ArchiveGroup,
  MessageArchiveRepository,
  type MessagePageCursor,
} from './message-archive.repository';
import { messagingError } from './messaging.errors';

const GROUP_PAGE_SIZE = 100;
const ROW_PAGE_SIZE = 5000;
const archivePrefix = (storeId: string) => `stores/${storeId}/archive/messages/`;
const pendingPrefix = (storeId: string) => `stores/${storeId}/archive/pending/`;
const archiveContentType = (attemptId: string) =>
  `application/gzip; dakly-archive-attempt=${attemptId}`;
const pendingPath = /^(\d{4}-(?:0[1-9]|1[0-2]))\/([\da-f]{64})\/([\da-f-]{36})$/;
const archivedFile = /^([\da-f-]{36})\.jsonl\.gz$/;
const identifier = z.uuid();
const archiveDigest = (key: string) => createHash('sha256').update(key).digest('hex');

type PendingArchive = { key: string; month: string; digest: string; attemptId: string };
type SettledArchive = { pendingKey: string; archiveKey: string; conversationId: string };

// One object per conversation and month, kept for the life of the store: the store purge deletes
// everything under stores/<id>/ (D39).
export const messageArchiveKey = (storeId: string, { conversationId, month }: ArchiveGroup) =>
  `${archivePrefix(storeId)}${month}/${conversationId}.jsonl.gz`;

@Injectable()
export class MessageArchiveService {
  private readonly erasedFiles: ErasedContactFilesService;

  constructor(
    @Inject(MessageArchiveRepository) private readonly repository: MessageArchiveRepository,
    @Inject(FILE_STORAGE_DRIVER) private readonly storage: FileStorageDriver,
  ) {
    this.erasedFiles = new ErasedContactFilesService(storage);
  }

  async archiveExpired(storeId: string) {
    // An unreadable archive still needs a retry, but it must not block fresh groups.
    const recovery = await this.recoverInterruptedWrites(storeId).catch((error: unknown) => ({
      error,
    }));
    for (;;) {
      const groups = await this.repository.expiredGroups(storeId, GROUP_PAGE_SIZE);
      for (const group of groups) await this.archiveGroup(storeId, group);
      if (groups.length < GROUP_PAGE_SIZE) break;
    }
    if (recovery) throw recovery.error;
  }

  // A timed-out upload may appear after the immediate retry. Keep unconfirmed attempts
  // discoverable without sweeping the whole archive or treating a restored DB as erasure evidence.
  private async recoverInterruptedWrites(storeId: string) {
    const prefix = pendingPrefix(storeId);
    const byMonth = new Map<string, PendingArchive[]>();
    let token: string | undefined;
    do {
      const page = await this.storage.listObjects(prefix, token);
      for (const { key } of page.objects) {
        const attempt = parsePendingArchive(prefix, key);
        if (!attempt) continue;
        const month = byMonth.get(attempt.month) ?? [];
        month.push(attempt);
        byMonth.set(attempt.month, month);
      }
      token = page.nextToken ?? undefined;
    } while (token);
    let failure: { error: unknown } | undefined;
    for (const [month, pending] of byMonth) {
      try {
        await this.recoverMonth(storeId, month, pending);
      } catch (error) {
        // Keep the failed month's checkpoints and still reconcile independent erasures.
        failure ??= { error };
      }
    }
    if (failure) throw failure.error;
  }

  private async recoverMonth(storeId: string, month: string, pending: PendingArchive[]) {
    const prefix = `${archivePrefix(storeId)}${month}/`;
    const byDigest = new Map<string, PendingArchive[]>();
    for (const attempt of pending) {
      const attempts = byDigest.get(attempt.digest) ?? [];
      attempts.push(attempt);
      byDigest.set(attempt.digest, attempts);
    }

    let confirmedArchiveRemains = false;
    let token: string | undefined;
    do {
      const page = await this.storage.listObjects(prefix, token);
      const settled: SettledArchive[] = [];
      for (const { key } of page.objects) {
        const result = await this.settledArchive(prefix, key, byDigest);
        if (result) settled.push(result);
      }
      if (await this.clearSettledAttempts(storeId, settled)) confirmedArchiveRemains = true;
      token = page.nextToken ?? undefined;
    } while (token);
    if (confirmedArchiveRemains) throw messagingError('MESSAGE_ARCHIVE_INCOMPLETE');
  }

  private async settledArchive(
    prefix: string,
    key: string,
    byDigest: Map<string, PendingArchive[]>,
  ): Promise<SettledArchive | undefined> {
    if (!key.startsWith(prefix)) return;
    const conversationId = archivedFile.exec(key.slice(prefix.length))?.[1];
    if (!conversationId || !identifier.safeParse(conversationId).success) return;
    const attempts = byDigest.get(archiveDigest(key));
    if (!attempts) return;
    const object = await this.storage.getObjectMetadata(key);
    const match = attempts.find(
      ({ attemptId }) => object?.contentType === archiveContentType(attemptId),
    );
    if (match) return { pendingKey: match.key, archiveKey: key, conversationId };
  }

  private async clearSettledAttempts(storeId: string, settled: SettledArchive[]) {
    const ids = [...new Set(settled.map(({ conversationId }) => conversationId))];
    const existing = new Set(await this.repository.existingConversations(storeId, ids));
    const erased = ids.filter((id) => !existing.has(id));
    if (erased.length) await this.erasedFiles.deleteFiles(storeId, erased, []);
    let confirmedArchiveRemains = false;
    for (const { pendingKey, archiveKey, conversationId } of settled) {
      if (!existing.has(conversationId) && (await this.storage.getObjectMetadata(archiveKey))) {
        confirmedArchiveRemains = true;
        continue;
      }
      await this.storage.deleteObject(pendingKey);
    }
    return confirmedArchiveRemains;
  }

  private async archiveGroup(storeId: string, group: ArchiveGroup) {
    const { rows, body } = await this.export(storeId, group);
    if (rows === 0) return;
    const attemptId = randomUUID();
    const key = messageArchiveKey(storeId, group);
    // Uncertain PUTs may never appear. Keep only a digest and an attempt ID in that record.
    const pending = `${pendingPrefix(storeId)}${group.month}/${archiveDigest(key)}/${attemptId}`;
    await this.storage.writeText(pending, '', 'text/plain');
    const contentType = archiveContentType(attemptId);
    await this.storage.writeBytes(key, body, contentType);
    const stored = await this.storage.getObjectMetadata(key);
    if (stored?.sizeBytes !== body.byteLength || stored.contentType !== contentType) {
      const existing = await this.repository.existingConversations(storeId, [group.conversationId]);
      if (existing.length) throw messagingError('MESSAGE_ARCHIVE_INCOMPLETE');
      await this.erasedFiles.deleteFiles(storeId, [group.conversationId], []);
      // A successful response does not prove that this attempt was visible to cleanup.
      return;
    }
    if (await this.repository.deleteGroup(storeId, group, rows)) {
      await this.storage.deleteObject(pending);
      return;
    }

    await this.erasedFiles.deleteFiles(storeId, [group.conversationId], []);
    // Cleanup lists archives to recover attachments. Retry if the confirmed object remains.
    if (await this.storage.getObjectMetadata(key))
      throw messagingError('MESSAGE_ARCHIVE_INCOMPLETE');
    await this.storage.deleteObject(pending);
  }

  // Rows go through one gzip stream a page at a time, so only compressed bytes pile up.
  private async export(storeId: string, group: ArchiveGroup) {
    const gzip = createGzip();
    const chunks: Buffer[] = [];
    const finished = new Promise<void>((resolve, reject) => {
      gzip.on('data', (chunk: Buffer) => chunks.push(chunk));
      gzip.on('end', resolve);
      gzip.on('error', reject);
    });
    let rows = 0;
    let cursor: MessagePageCursor | null = null;
    do {
      const page = await this.repository.page(storeId, group, cursor, ROW_PAGE_SIZE);
      if (page.lines.length > 0) gzip.write(`${page.lines.join('\n')}\n`);
      rows += page.lines.length;
      cursor = page.next;
    } while (cursor);
    gzip.end();
    await finished;

    return { rows, body: Buffer.concat(chunks) };
  }
}

function parsePendingArchive(prefix: string, key: string): PendingArchive | null {
  if (!key.startsWith(prefix)) return null;
  const [, month, digest, attemptId] = pendingPath.exec(key.slice(prefix.length)) ?? [];
  if (!month || !digest || !attemptId || !identifier.safeParse(attemptId).success) return null;
  return { key, month, digest, attemptId };
}
