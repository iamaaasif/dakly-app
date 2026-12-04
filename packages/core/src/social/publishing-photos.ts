import type { Logger } from '@nestjs/common';
import sharp from 'sharp';

import { instagramPhotoCrop } from '@dakly/contracts/instagram-photo-crop';
import type { FileStorageDriver } from '@dakly/providers/file-storage/file-storage-driver';
import type { MetaPost } from '@dakly/providers/social/meta-publishing-driver';

import { AppError } from '../platform/errors/app-error';
import { measureVendorCall } from '../platform/logging/vendor-call-metric';
import { HOUR_MS } from '../platform/time';
import { validateInstagramPhotos, validatePublishContent } from './post-content';
import type { AccountKind, PendingPost } from './social-publishing-targets';
import { socialError } from './social.errors';

const maximumPhotoBytes = 8 * 1024 * 1024;
const maximumPhotoWidth = 1440;
const maximumCropPixels = 40_000_000;

type PhotoStorage = Pick<FileStorageDriver, 'readBytes' | 'writeBytes'>;
type PhotoFile = { id: string; objectKey: string };
type PostPhotoSource = {
  id: string;
  kind: 'post' | 'story';
  instagramPhotoPositions: Record<string, number> | null;
};

type PhotoCheck = {
  fileIds: string[];
  rows: PhotoFile[];
  instagram: boolean;
  storage: Pick<FileStorageDriver, 'getObjectMetadata'>;
  logger: Logger;
};

export async function checkPublishingPhotos({
  fileIds,
  rows,
  instagram,
  storage,
  logger,
}: PhotoCheck) {
  const keys = new Map(rows.map(({ id, objectKey }) => [id, objectKey]));
  return Promise.all(
    fileIds.map(async (id) => {
      const objectKey = keys.get(id);
      if (!objectKey) throw socialError('POST_MEDIA_NOT_FOUND');
      const metadata = await measureVendorCall(
        logger,
        'post_photo_metadata',
        'Post photo metadata request measured',
        () => storage.getObjectMetadata(objectKey),
      );
      if (!metadata) throw socialError('POST_MEDIA_NOT_FOUND');
      if (instagram) validateInstagramPhotos([metadata]);
      return { id, objectKey };
    }),
  );
}

type PublishingPhotos = {
  storeId: string;
  post: PostPhotoSource;
  files: PhotoFile[];
  instagram: boolean;
  storage: PhotoStorage & Pick<FileStorageDriver, 'createDownloadUrl'>;
};

export async function publishingPhotoUrls({
  storeId,
  post,
  files,
  instagram,
  storage,
}: PublishingPhotos) {
  const urls: string[] = [];
  for (const file of files) {
    const key =
      instagram && post.kind === 'post'
        ? await prepareInstagramPhoto(storage, storeId, post, file)
        : file.objectKey;
    urls.push(storage.createDownloadUrl(key, HOUR_MS / 1_000));
  }
  return urls;
}

async function prepareInstagramPhoto(
  storage: PhotoStorage,
  storeId: string,
  post: PostPhotoSource,
  { id, objectKey }: PhotoFile,
) {
  const file = await storage.readBytes(objectKey, maximumPhotoBytes);
  if (file.kind === 'missing') throw socialError('POST_MEDIA_NOT_FOUND');
  if (file.kind === 'too_large') throw socialError('POST_INSTAGRAM_PHOTO_SIZE');

  const position = post.instagramPhotoPositions?.[id];
  const cropped = await cropInstagramPhoto(file.bytes, position).catch((error: unknown) => {
    if (error instanceof AppError) throw error;
    throw socialError('POST_INSTAGRAM_PHOTO_FORMAT');
  });
  if (!cropped) return objectKey;
  // A retry writes to the same key while the original stays available to Facebook.
  const cropKey = `stores/${storeId}/instagram-crops/${post.id}/${id}.jpg`;
  await storage.writeBytes(cropKey, cropped, 'image/jpeg');
  return cropKey;
}

async function cropInstagramPhoto(bytes: Uint8Array, position: number | undefined) {
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff)
    throw socialError('POST_INSTAGRAM_PHOTO_FORMAT');
  const { autoOrient } = await sharp(bytes).metadata();
  const crop = instagramPhotoCrop(autoOrient.width, autoOrient.height, position);
  if (!crop) return null;
  if (autoOrient.width * autoOrient.height > maximumCropPixels)
    throw socialError('POST_INSTAGRAM_PHOTO_DIMENSIONS');
  return sharp(bytes, { limitInputPixels: maximumCropPixels })
    .autoOrient()
    .extract(crop)
    .resize({ width: maximumPhotoWidth, withoutEnlargement: true })
    .jpeg()
    .toBuffer();
}

export async function publishingContent({
  storeId,
  match: { post, target },
  kind,
  storage,
  checkPhotos,
}: {
  storeId: string;
  match: PendingPost;
  kind: AccountKind;
  storage: PhotoStorage & Pick<FileStorageDriver, 'createDownloadUrl'>;
  checkPhotos: (fileIds: string[]) => Promise<PhotoFile[]>;
}): Promise<MetaPost> {
  const caption = target.captionOverride ?? post.caption ?? '';
  const instagram = kind === 'instagram';
  validatePublishContent(caption, post, instagram);
  const files = await checkPhotos(post.mediaFileIds);
  return {
    kind: post.kind,
    caption,
    linkUrl: post.linkUrl,
    photoUrls: await publishingPhotoUrls({ storeId, post, files, instagram, storage }),
  };
}
