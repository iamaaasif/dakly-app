import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { createGunzip } from 'node:zlib';

import { Inject, Injectable } from '@nestjs/common';
import { z } from 'zod';

import type { FileStorageDriver } from '@dakly/providers/file-storage/file-storage-driver';

import { FILE_STORAGE_DRIVER } from '../platform/file-storage/file-storage.provider';
import { messagingError } from './messaging.errors';

// Historical rows can have extra attachment fields. Erasure only reads the saved key.
const archivedMessage = z.object({
  attachments: z
    .array(z.object({ status: z.string(), objectKey: z.string().optional() }))
    .nullish(),
});

@Injectable()
export class ErasedContactFilesService {
  constructor(@Inject(FILE_STORAGE_DRIVER) private readonly storage: FileStorageDriver) {}

  // Runs after the erasure commits and may repeat: deleting a missing object is not an error.
  // Only keys inside the store's own folder are touched, whatever the message rows said.
  async deleteFiles(storeId: string, conversationIds: string[], attachmentKeys: string[]) {
    const folder = `stores/${storeId}/`;
    for (const key of attachmentKeys) {
      if (withinFolder(key, folder)) await this.storage.deleteObject(key);
    }
    if (conversationIds.length === 0) return;
    // Archive objects are named by conversation and month, so the months are found by listing.
    const archived = new Set(conversationIds.map((id) => `${id}.jsonl.gz`));
    const archiveFolder = `${folder}archive/messages/`;
    let token: string | undefined;
    do {
      const page = await this.storage.listObjects(archiveFolder, token);
      for (const { key } of page.objects) {
        const file = key.slice(key.lastIndexOf('/') + 1);
        if (withinFolder(key, archiveFolder) && archived.has(file)) {
          await this.deleteArchive(folder, key);
        }
      }
      token = page.nextToken ?? undefined;
    } while (token);
  }

  private async deleteArchive(folder: string, key: string) {
    const metadata = await this.storage.getObjectMetadata(key);
    if (!metadata) return;
    const file = await this.storage.readBytes(key, metadata.sizeBytes);
    if (file.kind === 'missing') return;
    if (file.kind !== 'found') throw messagingError('MESSAGE_ARCHIVE_INCOMPLETE');

    const attachments = await readArchivedAttachments(file.bytes, folder);
    // Keep the archive as the retry source until every attachment is gone.
    for (const attachment of attachments) await this.storage.deleteObject(attachment);
    await this.storage.deleteObject(key);
  }
}

async function readArchivedAttachments(bytes: Uint8Array, folder: string): Promise<Set<string>> {
  const keys = new Set<string>();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let lastLine = '';
  try {
    await pipeline(
      Readable.from([bytes]),
      createGunzip(),
      async (chunks: AsyncIterable<Buffer>) => {
        for await (const chunk of chunks) {
          const lines = (lastLine + decoder.decode(chunk, { stream: true })).split('\n');
          lastLine = lines.pop() ?? '';
          for (const line of lines) collectAttachmentKeys(line, folder, keys);
        }
        collectAttachmentKeys(lastLine + decoder.decode(), folder, keys);
      },
    );
  } catch {
    throw messagingError('MESSAGE_ARCHIVE_INCOMPLETE');
  }
  return keys;
}

function collectAttachmentKeys(line: string, folder: string, keys: Set<string>) {
  if (!line) return;
  const { attachments } = archivedMessage.parse(JSON.parse(line));
  for (const entry of attachments ?? []) {
    if (entry.status !== 'stored') continue;
    const key = z.string().min(1).parse(entry.objectKey);
    const chatFolders = ['messages', 'chat_photos', 'website-chat'];
    if (chatFolders.some((name) => withinFolder(key, `${folder}${name}/`))) keys.add(key);
  }
}

function withinFolder(key: string, folder: string): boolean {
  return key.startsWith(folder) && key.split('/').every((part) => part !== '.' && part !== '..');
}
