import sharp from 'sharp';
import { expect, it } from 'vitest';

import type { FileStorageDriver } from '@dakly/providers/file-storage/file-storage-driver';
import type { MalwareScanVerdict } from '@dakly/providers/malware-scan/malware-scan-driver';

import { screenStoredImage, sourceOfScreenedUpload } from './screened-upload';
import { UploadSafetyService } from './upload-safety.service';

const key = 'stores/a/products/photo';
const contentType = 'image/jpeg';

function fixture(bytes: Uint8Array, verdict: MalwareScanVerdict = 'clean') {
  const files = new Map([[key, bytes]]);
  const storage = {
    getObjectMetadata: async () => ({ contentType, sizeBytes: bytes.byteLength }),
    readBytes: async () => ({ kind: 'found', bytes: files.get(key) }),
    writeBytes: async (name: string, body: Uint8Array) => void files.set(name, body),
  } as unknown as FileStorageDriver;
  const uploads = new UploadSafetyService({ scan: async () => verdict });
  const check = (maxBytes = 500_000) =>
    screenStoredImage(storage, uploads, {
      sourceKey: key,
      declared: { contentType, sizeBytes: bytes.byteLength },
      maxBytes,
    });
  return { files, check };
}

async function image() {
  return sharp({ create: { width: 3, height: 2, channels: 3, background: 'red' } })
    .jpeg()
    .withMetadata({ orientation: 6 })
    .toBuffer();
}

it('stores only decoded pixels under a key the original upload cannot replace', async () => {
  const tail = Buffer.from('trailing non-image data');
  const { files, check } = fixture(Buffer.concat([await image(), tail]));
  const result = await check();
  expect(result.kind).toBe('stored');
  if (result.kind !== 'stored') throw new Error('Expected a screened photo');
  expect(sourceOfScreenedUpload(result.objectKey)).toBe(key);
  files.set(key, Buffer.from('replacement'));
  const screened = Buffer.from(files.get(result.objectKey)!);
  expect(screened.includes(tail)).toBe(false);
  const metadata = await sharp(screened).metadata();
  expect(metadata).toMatchObject({ width: 2, height: 3 });
  expect(metadata.exif).toBeUndefined();
});

it('publishes no copy for bad size, false type or a failed malware check', async () => {
  const bytes = await image();
  const mislabeled = fixture(Buffer.from('not a JPEG'));
  const tooLarge = fixture(bytes);
  const infected = fixture(bytes, 'infected');
  const unavailable = fixture(bytes, 'unavailable');
  expect(await mislabeled.check()).toEqual({ kind: 'invalid' });
  expect(await tooLarge.check(bytes.byteLength - 1)).toEqual({ kind: 'invalid' });
  expect(await infected.check()).toEqual({ kind: 'infected' });
  expect(await unavailable.check()).toEqual({ kind: 'unavailable' });
  for (const entry of [mislabeled, tooLarge, infected, unavailable]) {
    expect([...entry.files.keys()]).toEqual([key]);
  }
});
