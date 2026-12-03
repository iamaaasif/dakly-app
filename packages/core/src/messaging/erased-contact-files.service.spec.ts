import { gzipSync } from 'node:zlib';

import { describe, expect, it } from 'vitest';

import type { FileStorageDriver } from '@dakly/providers/file-storage/file-storage-driver';

import { ErasedContactFilesService } from './erased-contact-files.service';

const store = 'store-1';

const emptyArchive = gzipSync('{"attachments":[]}\n');

function service(archive: string[], contents: Record<string, Uint8Array> = {}, failOnce?: string) {
  const deleted: string[] = [];
  const pages = [archive.slice(0, 1), archive.slice(1)];
  const storage = {
    deleteObject: async (key: string) => {
      if (key === failOnce) {
        failOnce = undefined;
        throw new Error('Temporary storage failure');
      }
      deleted.push(key);
    },
    getObjectMetadata: async (key: string) => ({
      sizeBytes: (contents[key] ?? emptyArchive).byteLength,
      contentType: 'application/gzip',
    }),
    readBytes: async (key: string) => ({ kind: 'found', bytes: contents[key] ?? emptyArchive }),
    listObjects: async (_prefix: string, token?: string) => {
      const index = token ? 1 : 0;
      return {
        objects: pages[index]!.map((key) => ({ key, lastModified: new Date() })),
        nextToken: index === 0 ? 'next' : null,
      };
    },
  } as unknown as FileStorageDriver;
  return { instance: new ErasedContactFilesService(storage), deleted };
}

describe('ErasedContactFilesService', () => {
  it('deletes attachments and only the erased chats archives, across list pages', async () => {
    const { instance, deleted } = service([
      `stores/${store}/archive/messages/2026-01/chat-a.jsonl.gz`,
      `stores/${store}/archive/messages/2026-01/chat-b.jsonl.gz`,
      `stores/${store}/archive/messages/2026-02/chat-a.jsonl.gz`,
    ]);
    await instance.deleteFiles(store, ['chat-a'], [`stores/${store}/files/photo.jpg`]);
    expect(deleted).toEqual([
      `stores/${store}/files/photo.jpg`,
      `stores/${store}/archive/messages/2026-01/chat-a.jsonl.gz`,
      `stores/${store}/archive/messages/2026-02/chat-a.jsonl.gz`,
    ]);
  });

  it('deletes archived chat uploads before the archive and keeps other store and catalog files', async () => {
    const key = `stores/${store}/archive/messages/2026-01/chat-a.jsonl.gz`;
    const inbound = `stores/${store}/messages/msg-a/0`;
    const outgoing = `stores/${store}/chat_photos/photo-a`;
    const visitor = `stores/${store}/website-chat/visitor-b/photo-b`;
    const objects = [
      inbound,
      outgoing,
      visitor,
      `stores/${store}/chat_photos/./invalid.jpg`,
      `stores/${store}/products/product.jpg`,
      'stores/other-shop/messages/msg-x/0',
    ];
    const data = gzipSync(
      objects
        .map((objectKey) => JSON.stringify({ attachments: [{ status: 'stored', objectKey }] }))
        .join('\n'),
    );
    const { instance, deleted } = service([key], { [key]: data });
    await instance.deleteFiles(store, ['chat-a'], []);
    expect(deleted).toEqual([inbound, outgoing, visitor, key]);
  });

  it('retries from the archive when one attachment deletion fails', async () => {
    const archive = `stores/${store}/archive/messages/2026-01/chat-a.jsonl.gz`;
    const first = `stores/${store}/messages/msg-a/0`;
    const second = `stores/${store}/messages/msg-b/0`;
    const data = gzipSync(
      JSON.stringify({
        attachments: [first, second].map((objectKey) => ({ status: 'stored', objectKey })),
      }),
    );
    const { instance, deleted } = service([archive], { [archive]: data }, second);
    await expect(instance.deleteFiles(store, ['chat-a'], [])).rejects.toThrow(
      'Temporary storage failure',
    );
    expect(deleted).toEqual([first]);
    await instance.deleteFiles(store, ['chat-a'], []);
    expect(deleted).toEqual([first, first, second, archive]);
  });

  it('keeps an unreadable archive available for a retry', async () => {
    const key = `stores/${store}/archive/messages/2026-01/chat-a.jsonl.gz`;
    const { instance, deleted } = service([key], { [key]: Buffer.from('invalid gzip') });
    await expect(instance.deleteFiles(store, ['chat-a'], [])).rejects.toMatchObject({
      code: 'MESSAGE_ARCHIVE_INCOMPLETE',
    });
    expect(deleted).toEqual([]);
  });

  it('never deletes a key outside the store folder', async () => {
    const { instance, deleted } = service([]);
    await instance.deleteFiles(
      store,
      [],
      ['stores/other-store/files/photo.jpg', 'x.jpg', `stores/${store}/chat_photos/./invalid.jpg`],
    );
    expect(deleted).toEqual([]);
  });
});
