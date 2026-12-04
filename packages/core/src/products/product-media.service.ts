import { Inject, Injectable, Logger } from '@nestjs/common';

import {
  productPhotoUploadSchema,
  type ConfirmProductPhotoInput,
  type ProductPhotoResponse,
  type ProductPhotoUploadInput,
  type ProductPhotoUploadResponse,
} from '@dakly/contracts/products';
import type { FileStorageDriver } from '@dakly/providers/file-storage/file-storage-driver';

import { Clock } from '../platform/clock';
import { newId } from '../platform/database/new-id';
import { FILE_STORAGE_DRIVER } from '../platform/file-storage/file-storage.provider';
import { screenStoredImage } from '../platform/file-storage/screened-upload';
import { UploadSafetyService } from '../platform/file-storage/upload-safety.service';
import { measureVendorCall } from '../platform/logging/vendor-call-metric';
import { OutboxService } from '../platform/outbox/outbox.service';
import { ProductMediaRepository } from './product-media.repository';
import { productError } from './products.errors';
import { ProductsRepository } from './products.repository';

// A photo uploaded before its product exists. The nightly file purge deletes it once this
// expiry passes; creating the product clears the expiry.
const UNATTACHED_PHOTO_HOURS = 24;
const MAX_UNATTACHED_PHOTOS = 50;

@Injectable()
export class ProductMediaService {
  private readonly logger = new Logger(ProductMediaService.name);

  constructor(
    @Inject(ProductsRepository) private readonly repository: ProductsRepository,
    @Inject(ProductMediaRepository) private readonly pending: ProductMediaRepository,
    @Inject(OutboxService) private readonly outbox: OutboxService,
    @Inject(Clock) private readonly clock: Clock,
    @Inject(FILE_STORAGE_DRIVER) private readonly storage: FileStorageDriver,
    @Inject(UploadSafetyService) private readonly uploads: UploadSafetyService,
  ) {}

  async requestUpload(
    storeId: string,
    input: ProductPhotoUploadInput,
  ): Promise<ProductPhotoUploadResponse> {
    await this.assertRoomForPhoto(storeId);
    const fileId = newId();
    return {
      fileId,
      uploadUrl: this.storage.createUploadUrl(`stores/${storeId}/products/${fileId}`, 300, input),
    };
  }

  async confirm(
    storeId: string,
    userId: string,
    input: ConfirmProductPhotoInput,
  ): Promise<ProductPhotoResponse> {
    await this.assertRoomForPhoto(storeId);
    const photo = await this.screenPhoto(storeId, input);
    const now = this.clock.now();
    const added = await this.repository.insertPhoto(storeId, {
      ...input,
      ...photo,
      uploadedByUserId: userId,
      createdAt: now,
      expiresAt: new Date(now.getTime() + UNATTACHED_PHOTO_HOURS * 3_600_000),
    });
    if (!added) throw productError('PRODUCT_PHOTO_ALREADY_ADDED');
    return { id: input.fileId, url: this.storage.createDownloadUrl(photo.objectKey, 15 * 60) };
  }

  async screenPhoto(storeId: string, input: ConfirmProductPhotoInput) {
    const sourceKey = `stores/${storeId}/products/${input.fileId}`;
    const maxBytes = productPhotoUploadSchema.shape.sizeBytes.maxValue ?? input.sizeBytes;
    const photo = await measureVendorCall(
      this.logger,
      'product_photo_screening',
      'Product photo screening measured',
      () => screenStoredImage(this.storage, this.uploads, { sourceKey, declared: input, maxBytes }),
    );
    if (photo.kind !== 'stored') throw productError('PRODUCT_PHOTO_UPLOAD_INVALID');
    const { objectKey, contentType, sizeBytes } = photo;
    return { objectKey, contentType, sizeBytes };
  }

  // Runs inside the create transaction, so a missing or already used photo cancels the product.
  async attach(storeId: string, productId: string, fileIds: string[]): Promise<void> {
    if (fileIds.length === 0) return;
    const now = this.clock.now();
    if ((await this.pending.attachPendingPhotos(storeId, fileIds, now)) !== fileIds.length)
      throw productError('PRODUCT_PHOTO_NOT_FOUND');
    for (const fileId of fileIds)
      await this.outbox.publish({
        type: 'product.photo_added',
        storeId,
        occurredAt: now.toISOString(),
        payload: { productId, fileId },
      });
  }

  // The file behind the first photo of a product, for a picture the AI draws from it.
  async firstPhotoFile(storeId: string, productId: string) {
    const product = await this.repository.findById(storeId, productId);
    if (!product) throw productError('PRODUCT_NOT_FOUND');
    const [photo] = product.photos;
    return (
      photo && {
        objectKey: photo.objectKey,
        contentType: photo.contentType,
        sizeBytes: photo.sizeBytes,
      }
    );
  }

  private async assertRoomForPhoto(storeId: string): Promise<void> {
    if ((await this.pending.countPendingPhotos(storeId, this.clock.now())) >= MAX_UNATTACHED_PHOTOS)
      throw productError('PRODUCT_MEDIA_PENDING_LIMIT');
  }
}
