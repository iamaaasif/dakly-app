import { createHash } from 'node:crypto';

import type {
  FileObjectMetadata,
  FileStorageDriver,
} from '@dakly/providers/file-storage/file-storage-driver';

import type { UploadSafetyService } from './upload-safety.service';

export async function storeScreenedUpload<ContentType extends string>(
  storage: FileStorageDriver,
  sourceKey: string,
  bytes: Uint8Array,
  contentType: ContentType,
) {
  // The original can still be overwritten through its signed URL.
  const digest = createHash('sha256').update(bytes).digest('hex');
  const objectKey = `${sourceKey}/screened/${digest}`;
  await storage.writeBytes(objectKey, bytes, contentType);
  return { objectKey, contentType, sizeBytes: bytes.byteLength };
}

export function sourceOfScreenedUpload(key: string) {
  const source = /^(.*)\/screened\/[0-9a-f]{64}$/u.exec(key)?.[1];
  return source || undefined;
}

export async function screenStoredImage<ContentType extends string>(
  storage: FileStorageDriver,
  uploads: UploadSafetyService,
  {
    sourceKey,
    declared,
    maxBytes,
  }: {
    sourceKey: string;
    declared: Pick<FileObjectMetadata, 'sizeBytes'> & { contentType: ContentType };
    maxBytes: number;
  },
) {
  if (declared.sizeBytes <= 0 || declared.sizeBytes > maxBytes) return { kind: 'invalid' } as const;
  const stored = await storage.getObjectMetadata(sourceKey);
  if (stored?.sizeBytes !== declared.sizeBytes || stored.contentType !== declared.contentType)
    return { kind: 'invalid' } as const;
  const file = await storage.readBytes(sourceKey, declared.sizeBytes);
  if (file.kind !== 'found' || file.bytes.byteLength !== declared.sizeBytes)
    return { kind: 'invalid' } as const;
  const screened = await uploads.screenImage(file.bytes, declared.contentType, maxBytes);
  if (screened.kind !== 'image') return screened;
  return {
    kind: 'stored',
    ...(await storeScreenedUpload(storage, sourceKey, screened.bytes, declared.contentType)),
  } as const;
}
