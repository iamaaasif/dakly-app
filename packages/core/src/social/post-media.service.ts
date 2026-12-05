import { Inject, Injectable, Logger } from '@nestjs/common';

import {
  postPhotoUploadSchema,
  type ConfirmPostPhotoInput,
  type PostPhotoResponse,
  type PostPhotoUploadInput,
  type PostPhotoUploadResponse,
} from '@dakly/contracts/social';
import type { FileStorageDriver } from '@dakly/providers/file-storage/file-storage-driver';

import { Clock } from '../platform/clock';
import { newId } from '../platform/database/new-id';
import { FILE_STORAGE_DRIVER } from '../platform/file-storage/file-storage.provider';
import { screenStoredImage } from '../platform/file-storage/screened-upload';
import { UploadSafetyService } from '../platform/file-storage/upload-safety.service';
import { measureVendorCall } from '../platform/logging/vendor-call-metric';
import { socialError } from './social.errors';
import { SocialRepository } from './social.repository';

const objectKeyOf = (storeId: string, fileId: string) => `stores/${storeId}/post_media/${fileId}`;

@Injectable()
export class PostMediaService {
  private readonly logger = new Logger(PostMediaService.name);

  constructor(
    @Inject(SocialRepository) private readonly repository: SocialRepository,
    @Inject(Clock) private readonly clock: Clock,
    @Inject(FILE_STORAGE_DRIVER) private readonly storage: FileStorageDriver,
    @Inject(UploadSafetyService) private readonly uploads: UploadSafetyService,
  ) {}

  requestUpload(storeId: string, input: PostPhotoUploadInput): PostPhotoUploadResponse {
    const fileId = newId();
    return {
      fileId,
      uploadUrl: this.storage.createUploadUrl(objectKeyOf(storeId, fileId), 300, input),
    };
  }

  // A picture the AI made: the bytes are written first, then the file row, so a row never points
  // at a missing object.
  async saveGenerated(
    storeId: string,
    userId: string,
    bytes: Uint8Array,
  ): Promise<PostPhotoResponse> {
    const fileId = newId();
    const objectKey = objectKeyOf(storeId, fileId);
    await this.storage.writeBytes(objectKey, bytes, 'image/jpeg');
    const file = await this.repository.insertPostMedia(storeId, {
      fileId,
      contentType: 'image/jpeg',
      sizeBytes: bytes.byteLength,
      objectKey,
      uploadedByUserId: userId,
      createdAt: this.clock.now(),
    });
    if (!file) throw socialError('POST_MEDIA_ALREADY_ADDED');
    return { id: file.id, url: this.storage.createDownloadUrl(file.objectKey, 15 * 60) };
  }

  async confirm(
    storeId: string,
    userId: string,
    input: ConfirmPostPhotoInput,
  ): Promise<PostPhotoResponse> {
    const sourceKey = objectKeyOf(storeId, input.fileId);
    const maxBytes = postPhotoUploadSchema.shape.sizeBytes.maxValue ?? input.sizeBytes;
    const photo = await measureVendorCall(
      this.logger,
      'post_photo_screening',
      'Post photo screening measured',
      () => screenStoredImage(this.storage, this.uploads, { sourceKey, declared: input, maxBytes }),
    );
    if (photo.kind !== 'stored') throw socialError('POST_MEDIA_UPLOAD_INVALID');
    const { objectKey, contentType, sizeBytes } = photo;
    const file = await this.repository.insertPostMedia(storeId, {
      fileId: input.fileId,
      objectKey,
      contentType,
      sizeBytes,
      uploadedByUserId: userId,
      createdAt: this.clock.now(),
    });
    if (!file) throw socialError('POST_MEDIA_ALREADY_ADDED');
    return { id: file.id, url: this.storage.createDownloadUrl(file.objectKey, 15 * 60) };
  }
}
