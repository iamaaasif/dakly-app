import { randomUUID } from 'node:crypto';

import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import type { PostPhotoUploadInput } from '@dakly/contracts/social';
import type { FileStorageDriver } from '@dakly/providers/file-storage/file-storage-driver';
import type { MalwareScanVerdict } from '@dakly/providers/malware-scan/malware-scan-driver';

import { OwnerIsolationFixture } from '../../test/owner-isolation-fixture';
import { UploadSafetyService } from '../platform/file-storage/upload-safety.service';
import { validateInstagramPhotos } from './post-content';
import { PostMediaService } from './post-media.service';
import { SocialRepository } from './social.repository';

const formats = { 'image/jpeg': 'jpeg', 'image/png': 'png', 'image/webp': 'webp' } as const;

describe('PostMediaService', () => {
  const fixture = new OwnerIsolationFixture();
  const now = new Date('2026-11-20T06:00:00Z');
  const stored = new Map<string, { contentType: string; bytes: Uint8Array }>();

  beforeAll(() => fixture.setup());
  afterAll(() => fixture.close());

  const storage = {
    createUploadUrl: (key: string) => `https://storage.test/upload/${key}`,
    createDownloadUrl: (key: string) => `https://storage.test/${key}`,
    getObjectMetadata: async (key: string) => {
      const file = stored.get(key);
      return file ? { contentType: file.contentType, sizeBytes: file.bytes.byteLength } : null;
    },
    readBytes: async (key: string) => {
      const file = stored.get(key);
      return file ? { kind: 'found', bytes: file.bytes } : { kind: 'missing' };
    },
    writeBytes: async (key: string, bytes: Uint8Array, contentType: string) => {
      stored.set(key, { bytes, contentType });
    },
  } as unknown as FileStorageDriver;
  const repository = () => new SocialRepository(fixture.tenant);
  const service = (verdict: MalwareScanVerdict = 'clean') =>
    new PostMediaService(
      repository(),
      { now: () => now },
      storage,
      new UploadSafetyService({ scan: async () => verdict }),
    );

  async function photoBytes(contentType: PostPhotoUploadInput['contentType'], color = '#99aabb') {
    return sharp({ create: { width: 2, height: 2, channels: 3, background: color } })
      .toFormat(formats[contentType])
      .toBuffer();
  }

  // The browser uploads straight to storage, so the test writes the object there itself.
  async function upload(
    storeId: string,
    contentType: PostPhotoUploadInput['contentType'] = 'image/jpeg',
    bytes?: Uint8Array,
  ) {
    const body = bytes ?? (await photoBytes(contentType));
    const sizeBytes = body.byteLength;
    const { fileId, uploadUrl } = service().requestUpload(storeId, { contentType, sizeBytes });
    stored.set(new URL(uploadUrl).pathname.replace('/upload/', ''), { contentType, bytes: body });
    return { fileId, contentType, sizeBytes };
  }

  const fileRows = (fileId: string) =>
    fixture.connection.pool.query('select store_id, purpose, status from files where id=$1', [
      fileId,
    ]);

  it('asks storage for an upload link under the store and writes no file row yet', async () => {
    const { fileId, uploadUrl } = service().requestUpload(fixture.a, {
      contentType: 'image/jpeg',
      sizeBytes: 2048,
    });

    expect(uploadUrl).toContain(`stores/${fixture.a}/post_media/${fileId}`);
    expect((await fileRows(fileId)).rowCount).toBe(0);
  });

  it.each(['image/jpeg', 'image/png', 'image/webp'] as const)(
    'serves a screened %s copy from a key reserved for the server',
    async (contentType) => {
      const photo = await upload(fixture.a, contentType);
      const sourceKey = `stores/${fixture.a}/post_media/${photo.fileId}`;

      const confirmed = await service().confirm(fixture.a, fixture.userA, photo);
      const servedKey = new URL(confirmed.url).pathname.slice(1);
      expect(confirmed.id).toBe(photo.fileId);
      expect(servedKey).toMatch(new RegExp(`^${sourceKey}/screened/[0-9a-f]{64}$`));
      const servedPhoto = stored.get(servedKey);
      expect(servedPhoto).toBeDefined();
      expect(servedPhoto?.contentType).toBe(contentType);
      expect((await fileRows(photo.fileId)).rows).toEqual([
        { store_id: fixture.a, purpose: 'post_media', status: 'ready' },
      ]);
      expect(await repository().listPostMedia(fixture.a, [photo.fileId], now)).toMatchObject([
        { id: photo.fileId, objectKey: servedKey, contentType },
      ]);
      stored.set(sourceKey, { contentType, bytes: await photoBytes(contentType, '#112233') });
      expect(stored.get(servedKey)).toEqual(servedPhoto);
    },
  );

  it('refuses bytes that do not match the declared image type', async () => {
    const photo = await upload(fixture.a, 'image/jpeg', await photoBytes('image/png'));

    await expect(service().confirm(fixture.a, fixture.userA, photo)).rejects.toMatchObject({
      code: 'POST_MEDIA_UPLOAD_INVALID',
    });
    expect((await fileRows(photo.fileId)).rowCount).toBe(0);
  });

  it.each(['infected', 'unavailable'] as const)(
    'keeps a photo private when the scanner returns %s',
    async (verdict) => {
      const photo = await upload(fixture.a);

      await expect(service(verdict).confirm(fixture.a, fixture.userA, photo)).rejects.toMatchObject(
        {
          code: 'POST_MEDIA_UPLOAD_INVALID',
        },
      );
      expect((await fileRows(photo.fileId)).rowCount).toBe(0);
    },
  );

  it('preserves the existing generated photo path even when the upload scanner is unavailable', async () => {
    const bytes = await photoBytes('image/jpeg');
    const saved = await service('unavailable').saveGenerated(fixture.a, fixture.userA, bytes);

    const key = `stores/${fixture.a}/post_media/${saved.id}`;
    expect(saved.url).toBe(`https://storage.test/${key}`);
    expect(stored.get(key)).toEqual({ bytes, contentType: 'image/jpeg' });
    expect(await repository().listPostMedia(fixture.a, [saved.id], now)).toMatchObject([
      { id: saved.id, objectKey: key, contentType: 'image/jpeg' },
    ]);
  });

  it('refuses a photo that is missing from storage or differs from what was announced', async () => {
    const photo = await upload(fixture.a);

    for (const input of [
      { ...photo, fileId: randomUUID() },
      { ...photo, sizeBytes: photo.sizeBytes + 1 },
      { ...photo, contentType: 'image/png' },
    ])
      await expect(service().confirm(fixture.a, fixture.userA, input)).rejects.toMatchObject({
        code: 'POST_MEDIA_UPLOAD_INVALID',
      });
    expect((await fileRows(photo.fileId)).rowCount).toBe(0);
  });

  it('refuses to add the same photo twice', async () => {
    const photo = await upload(fixture.a);
    await service().confirm(fixture.a, fixture.userA, photo);

    await expect(service().confirm(fixture.a, fixture.userA, photo)).rejects.toMatchObject({
      code: 'POST_MEDIA_ALREADY_ADDED',
    });
  });

  it('does not let another store confirm or use a photo uploaded for this one', async () => {
    const photo = await upload(fixture.a);
    await service().confirm(fixture.a, fixture.userA, photo);

    await expect(service().confirm(fixture.b, fixture.userB, photo)).rejects.toMatchObject({
      code: 'POST_MEDIA_UPLOAD_INVALID',
    });
    expect(await repository().listPostMedia(fixture.b, [photo.fileId], now)).toEqual([]);
  });

  it('applies the Instagram JPEG rule to an uploaded photo', async () => {
    const png = await upload(fixture.a, 'image/png');
    const jpeg = await upload(fixture.a, 'image/jpeg');
    await service().confirm(fixture.a, fixture.userA, png);
    await service().confirm(fixture.a, fixture.userA, jpeg);

    const photos = await repository().listPostMedia(fixture.a, [png.fileId, jpeg.fileId], now);

    expect(() => validateInstagramPhotos(photos)).toThrow(
      expect.objectContaining({ code: 'POST_INSTAGRAM_PHOTO_FORMAT' }),
    );
    expect(() =>
      validateInstagramPhotos(photos.filter(({ id }) => id === jpeg.fileId)),
    ).not.toThrow();
  });
});
