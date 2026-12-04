import { describe, expect, it } from 'vitest';

import type { FileStorageDriver } from '@dakly/providers/file-storage/file-storage-driver';
import type { MalwareScanVerdict } from '@dakly/providers/malware-scan/malware-scan-driver';

import { AppError } from '../platform/errors/app-error';
import { UploadSafetyService } from '../platform/file-storage/upload-safety.service';
import { WebsiteVisitorUploadsService } from './website-visitor-uploads.service';

const identity = { storeId: 'store-1', visitorId: 'visitor-1', channelConnectionId: 'conn-1' };
const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGNgYGAAAAAEAAH2FzhVAAAAAElFTkSuQmCC',
  'base64',
);

function build({
  isVerified = true,
  allowed = true,
  verdict = 'clean' as MalwareScanVerdict,
} = {}) {
  const claims = new Map<string, string>();
  const objects = new Map<string, { contentType: string; bytes: Uint8Array }>();
  const deleted: string[] = [];
  const valkey = {
    connection: {
      exists: async () => (isVerified ? 1 : 0),
      set: async (key: string, value: string) => void claims.set(key, value),
      get: async (key: string) => claims.get(key) ?? null,
    },
  };
  const storage = {
    createUploadUrl: (key: string) => `https://storage.test/${key}`,
    getObjectMetadata: async (key: string) => {
      const object = objects.get(key);
      return object && { contentType: object.contentType, sizeBytes: object.bytes.byteLength };
    },
    readBytes: async (key: string) => {
      const object = objects.get(key);
      return object ? { kind: 'found', bytes: object.bytes } : { kind: 'missing' };
    },
    writeBytes: async (key: string, bytes: Uint8Array, contentType: string) => {
      objects.set(key, { bytes, contentType });
    },
    deleteObject: async (key: string) => void deleted.push(key),
  } as unknown as FileStorageDriver;
  const limiter = { consume: async () => ({ allowed, retryAfter: 1 }) };
  const service = new WebsiteVisitorUploadsService(
    valkey as never,
    limiter as never,
    storage,
    new UploadSafetyService({ scan: async () => verdict }),
  );
  return { service, objects, deleted };
}

const code = (work: Promise<unknown>) =>
  work.then(
    () => 'ok',
    (error: unknown) => (error instanceof AppError ? error.code : 'other'),
  );

describe('website visitor photos', () => {
  it('gives a link inside the visitor folder, and accepts the photo that was declared', async () => {
    const { service, objects } = build();
    const upload = await service.presign(identity, {
      contentType: 'image/png',
      sizeBytes: png.length,
    });
    expect(upload.uploadUrl).toBe(
      `https://storage.test/stores/store-1/website-chat/visitor-1/${upload.uploadId}`,
    );
    objects.set(`stores/store-1/website-chat/visitor-1/${upload.uploadId}`, {
      contentType: 'image/png',
      bytes: png,
    });
    expect(await service.claim(identity, [upload.uploadId])).toEqual([
      {
        objectKey: expect.stringContaining(`/${upload.uploadId}/screened/`),
        contentType: 'image/png',
        sizeBytes: expect.any(Number),
      },
    ]);
  });

  it('gives an unchecked visitor a few photos, then asks for the bot check; past the rate limit it refuses', async () => {
    const input = { contentType: 'image/png', sizeBytes: 10 } as const;
    expect(await code(build({ isVerified: false }).service.presign(identity, input))).toBe('ok');
    expect(
      await code(build({ isVerified: false, allowed: false }).service.presign(identity, input)),
    ).toBe('WEBSITE_CHAT_BOT_CHECK_FAILED');
    expect(await code(build({ allowed: false }).service.presign(identity, input))).toBe(
      'WEBSITE_CHAT_RATE_LIMITED',
    );
  });

  it('refuses an id nobody issued, another visitor id, a missing upload and a wrong size', async () => {
    const { service, objects } = build();
    expect(await code(service.claim(identity, ['11111111-1111-1111-1111-111111111111']))).toBe(
      'WEBSITE_CHAT_UPLOAD_INVALID',
    );
    const upload = await service.presign(identity, { contentType: 'image/png', sizeBytes: 99 });
    const other = { ...identity, visitorId: 'visitor-2' };
    expect(await code(service.claim(other, [upload.uploadId]))).toBe('WEBSITE_CHAT_UPLOAD_INVALID');
    expect(await code(service.claim(identity, [upload.uploadId]))).toBe(
      'WEBSITE_CHAT_UPLOAD_INVALID',
    );
    objects.set(`stores/store-1/website-chat/visitor-1/${upload.uploadId}`, {
      contentType: 'image/png',
      bytes: png,
    });
    expect(await code(service.claim(identity, [upload.uploadId]))).toBe(
      'WEBSITE_CHAT_UPLOAD_INVALID',
    );
  });

  it('refuses a photo when malware is found or the scanner is unavailable', async () => {
    for (const verdict of ['infected', 'unavailable'] as const) {
      const { service, objects } = build({ verdict });
      const upload = await service.presign(identity, {
        contentType: 'image/png',
        sizeBytes: png.length,
      });
      objects.set(new URL(upload.uploadUrl).pathname.slice(1), {
        contentType: 'image/png',
        bytes: png,
      });
      await expect(service.claim(identity, [upload.uploadId])).rejects.toMatchObject({
        code: 'WEBSITE_CHAT_UPLOAD_INVALID',
      });
      expect([...objects.keys()].some((key) => key.includes('/screened/'))).toBe(false);
    }
  });

  it('deletes and refuses a file whose bytes are not the declared type', async () => {
    const { service, objects, deleted } = build();
    const page = new TextEncoder().encode('<html><script>alert(1)</script>');
    const upload = await service.presign(identity, {
      contentType: 'image/png',
      sizeBytes: page.length,
    });
    const key = `stores/store-1/website-chat/visitor-1/${upload.uploadId}`;
    objects.set(key, { contentType: 'image/png', bytes: page });
    expect(await code(service.claim(identity, [upload.uploadId]))).toBe(
      'WEBSITE_CHAT_UPLOAD_INVALID',
    );
    expect(deleted).toEqual([key]);
  });
});
