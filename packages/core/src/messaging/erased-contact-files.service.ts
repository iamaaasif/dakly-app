import { pipeline } from 'node:stream/promises';
import { StringDecoder } from 'node:string_decoder';
import { createGunzip } from 'node:zlib';

import { Inject, Injectable } from '@nestjs/common';
import { z } from 'zod';

import type { FileStorageDriver } from '@dakly/providers/file-storage/file-storage-driver';

import { FILE_STORAGE_DRIVER } from '../platform/file-storage/file-storage.provider';
import { messagingError } from './messaging.errors';

const chatFolders = ['messages', 'chat_photos', 'website-chat', 'files'];
const screenedVisitorPhoto = /^([0-9a-f-]{36})\/([0-9a-f-]{36})\/screened\/[0-9a-f]{64}$/u;
const screenedStaffPhoto = /^screened\/([0-9a-f-]{36})\/[0-9a-f]{64}$/u;

function withinFolder(key: string, folder: string): boolean {
  return key.startsWith(folder) && key.split('/').every((part) => part !== '.' && part !== '..');
}

const archivedMessageSchema = z.object({
  attachments: z.array(z.object({ objectKey: z.string().nullish() })).nullish(),
});

function archiveAttachmentKeys(line: string): string[] {
  try {
    const message = archivedMessageSchema.parse(JSON.parse(line));
    return (message.attachments ?? []).flatMap(({ objectKey }) => (objectKey ? [objectKey] : []));
  } catch {
    // Parse errors can contain the original message text.
    throw messagingError('MESSAGE_ARCHIVE_UNREADABLE');
  }
}

async function* archiveLines(input: AsyncIterable<Buffer>) {
  const decoder = new StringDecoder('utf8');
  let partial = '';
  for await (const chunk of input) {
    const lines = (partial + decoder.write(chunk)).split('\n');
    partial = lines.pop() ?? '';
    yield* lines;
  }
  const final = partial + decoder.end();
  if (final) yield final;
}

@Injectable()
export class ErasedContactFilesService {
  constructor(@Inject(FILE_STORAGE_DRIVER) private readonly storage: FileStorageDriver) {}

  // Runs after the erasure commits and may repeat: deleting a missing object is not an error.
  // Only keys inside the store's own folder are touched, whatever the message rows said.
  async deleteFiles(storeId: string, conversationIds: string[], attachmentKeys: string[]) {
    const folder = `stores/${storeId}/`;
    for (const key of attachmentKeys) {
      if (withinFolder(key, folder)) await this.deleteAttachment(folder, key);
    }
    if (conversationIds.length === 0) return;
    // Archive objects are named by conversation and month, so the months are found by listing.
    const archiveFolder = `${folder}archive/messages/`;
    const archived = new Set(conversationIds.map((id) => `${id}.jsonl.gz`));
    let token: string | undefined;
    do {
      const page = await this.storage.listObjects(archiveFolder, token);
      for (const { key } of page.objects) {
        if (withinFolder(key, archiveFolder) && archived.has(key.slice(key.lastIndexOf('/') + 1))) {
          await this.deleteArchive(folder, key);
        }
      }
      token = page.nextToken ?? undefined;
    } while (token);
  }

  private async deleteAttachment(storeFolder: string, key: string) {
    const photoFolder = `${storeFolder}chat_photos/`;
    if (withinFolder(key, photoFolder)) {
      const uploadId = screenedStaffPhoto.exec(key.slice(photoFolder.length))?.[1];
      if (uploadId && z.uuid().safeParse(uploadId).success)
        await this.storage.deleteObject(`${photoFolder}${uploadId}`);
    }
    const visitorFolder = `${storeFolder}website-chat/`;
    if (withinFolder(key, visitorFolder)) {
      const [, visitor, upload] = screenedVisitorPhoto.exec(key.slice(visitorFolder.length)) ?? [];
      if (z.uuid().safeParse(visitor).success && z.uuid().safeParse(upload).success)
        await this.storage.deleteObject(`${visitorFolder}${visitor}/${upload}`);
    }
    await this.storage.deleteObject(key);
  }

  private async deleteArchive(storeFolder: string, key: string): Promise<void> {
    const metadata = await this.storage.getObjectMetadata(key);
    if (!metadata) return;
    const file = await this.storage.readBytes(key, metadata.sizeBytes);
    if (file.kind === 'missing') return;
    if (file.kind === 'too_large') throw messagingError('MESSAGE_ARCHIVE_UNREADABLE');

    // Keep the archive until every attachment is gone so a retry can recover the keys.
    await pipeline([file.bytes], createGunzip(), async (input) => {
      const deleted = new Set<string>([key]);
      for await (const line of archiveLines(input)) {
        for (const attachmentKey of archiveAttachmentKeys(line)) {
          if (deleted.has(attachmentKey)) continue;
          if (!chatFolders.some((name) => withinFolder(attachmentKey, `${storeFolder}${name}/`)))
            continue;
          await this.deleteAttachment(storeFolder, attachmentKey);
          deleted.add(attachmentKey);
        }
      }
    });
    await this.storage.deleteObject(key);
  }
}
