import { gzipSync } from 'node:zlib';

import { describe, expect, it } from 'vitest';

import type { FileStorageDriver } from '@dakly/providers/file-storage/file-storage-driver';

import { ErasedContactFilesService } from './erased-contact-files.service';

const store = 'store-1';

function service(archive: string[], archivedFiles = new Map<string, string[]>(), failKey?: string) {
  const deleted: string[] = [];
  const pages = [archive.slice(0, 1), archive.slice(1)];
  const objects = new Map(
    archive.map((key) => [
      key,
      gzipSync(
        `${JSON.stringify({
          attachments: (archivedFiles.get(key) ?? []).map((objectKey) => ({ objectKey })),
        })}\n`,
      ),
    ]),
  );
  const storage = {
    deleteObject: async (key: string) => {
      if (key === failKey) {
        failKey = undefined;
        throw new Error('Storage unavailable');
      }
      objects.delete(key);
      deleted.push(key);
    },
    getObjectMetadata: async (key: string) => {
      const bytes = objects.get(key);
      return bytes ? { sizeBytes: bytes.length } : null;
    },
    readBytes: async (key: string, maxBytes: number) => {
      const bytes = objects.get(key);
      if (!bytes) return { kind: 'missing' };
      return bytes.length > maxBytes ? { kind: 'too_large' } : { kind: 'found', bytes };
    },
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

  it('never deletes a key outside the store folder', async () => {
    const { instance, deleted } = service([]);
    await instance.deleteFiles(
      store,
      [],
      ['stores/other-store/files/photo.jpg', 'x.jpg', `stores/${store}/chat_photos/./invalid.jpg`],
    );
    expect(deleted).toEqual([]);
  });

  it('erases the original upload of both live and archived screened staff photos', async () => {
    const folder = `stores/${store}/chat_photos`;
    const liveId = 'c9216941-9f4d-43ab-a622-57f08d17dde5';
    const archivedId = '71cceb87-7caa-4066-b88f-a1f7883c60a4';
    const live = `${folder}/screened/${liveId}/${'a'.repeat(64)}`;
    const archived = `${folder}/screened/${archivedId}/${'b'.repeat(64)}`;
    const archive = `stores/${store}/archive/messages/2026-01/chat-a.jsonl.gz`;
    const { instance, deleted } = service([archive], new Map([[archive, [archived]]]));
    await instance.deleteFiles(store, ['chat-a'], [live]);
    expect(new Set(deleted)).toEqual(
      new Set([live, `${folder}/${liveId}`, archived, `${folder}/${archivedId}`, archive]),
    );
  });

  it('erases the visitor upload behind a screened widget photo', async () => {
    const visitor = 'c9216941-9f4d-43ab-a622-57f08d17dde5';
    const upload = '71cceb87-7caa-4066-b88f-a1f7883c60a4';
    const source = `stores/${store}/website-chat/${visitor}/${upload}`;
    const key = `${source}/screened/${'a'.repeat(64)}`;
    const { instance, deleted } = service([]);
    await instance.deleteFiles(store, [], [key]);
    expect(deleted).toEqual([source, key]);
  });

  it('deletes attachments listed in the erased chat archives', async () => {
    const archive = `stores/${store}/archive/messages/2026-01/chat-a.jsonl.gz`;
    const otherArchive = `stores/${store}/archive/messages/2026-01/chat-b.jsonl.gz`;
    const photo = `stores/${store}/files/archived-photo.jpg`;
    const { instance, deleted } = service(
      [archive, otherArchive],
      new Map([
        [
          archive,
          [
            photo,
            `stores/${store}/website-chat/visitor-a/photo-a`,
            `stores/${store}/chat_photos/./invalid.jpg`,
            `stores/${store}/products/shared.jpg`,
            'stores/another-store/files/photo.jpg',
          ],
        ],
        [otherArchive, [`stores/${store}/files/other-chat.jpg`]],
      ]),
    );

    await instance.deleteFiles(store, ['chat-a'], []);

    expect(deleted).toEqual([photo, `stores/${store}/website-chat/visitor-a/photo-a`, archive]);
  });

  it('can retry an attachment deletion using the retained archive', async () => {
    const archive = `stores/${store}/archive/messages/2026-01/chat-a.jsonl.gz`;
    const photo = `stores/${store}/files/archived-photo.jpg`;
    const { instance, deleted } = service([archive], new Map([[archive, [photo]]]), photo);

    await expect(instance.deleteFiles(store, ['chat-a'], [])).rejects.toThrow(
      'Storage unavailable',
    );
    await instance.deleteFiles(store, ['chat-a'], []);

    expect(deleted).toEqual([photo, archive]);
  });
});
