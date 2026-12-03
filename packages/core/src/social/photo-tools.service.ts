import { Inject, Injectable } from '@nestjs/common';

import type { PhotoToolsInput, PostPhotoResponse } from '@dakly/contracts/social';
import type { StoreAccess } from '@dakly/contracts/team';
import type { FileStorageDriver } from '@dakly/providers/file-storage/file-storage-driver';
import type { PhotoToolsDriver } from '@dakly/providers/image/photo-tools-driver';

import { Clock } from '../platform/clock';
import { AppError, PLATFORM_ERRORS } from '../platform/errors/app-error';
import { FILE_STORAGE_DRIVER } from '../platform/file-storage/file-storage.provider';
import { ProductsService } from '../products/products.service';
import { TeamService } from '../team/team.service';
import { PostMediaService } from './post-media.service';
import { socialError } from './social.errors';
import { SocialRepository } from './social.repository';

export const PHOTO_TOOLS_DRIVER = Symbol('PHOTO_TOOLS_DRIVER');
const maxBytes = 5 * 1024 * 1024;

@Injectable()
export class PhotoToolsService {
  constructor(
    @Inject(PHOTO_TOOLS_DRIVER) private readonly driver: PhotoToolsDriver | null,
    @Inject(SocialRepository) private readonly repository: SocialRepository,
    @Inject(Clock) private readonly clock: Clock,
    @Inject(FILE_STORAGE_DRIVER) private readonly storage: FileStorageDriver,
    @Inject(PostMediaService) private readonly media: PostMediaService,
    @Inject(ProductsService) private readonly products: ProductsService,
    @Inject(TeamService) private readonly team: TeamService,
  ) {}

  enabled() {
    return this.driver !== null;
  }

  async edit(
    storeId: string,
    userId: string,
    access: StoreAccess,
    input: PhotoToolsInput,
  ): Promise<PostPhotoResponse> {
    const driver = this.driver;
    if (!driver) throw socialError('POST_PHOTO_TOOLS_DISABLED');
    const pricePoisha = input.priceProductId
      ? await this.savedPrice(storeId, access, input.priceProductId)
      : undefined;
    const { photo, logo } = await this.readPhotos(storeId, input);
    const bytes = await driver
      .edit({
        photo,
        logo,
        pricePoisha,
        shape: input.shape,
        removeBackground: input.removeBackground,
      })
      .catch(() => {
        throw socialError('POST_PHOTO_TOOLS_INVALID');
      });
    if (bytes.byteLength === 0 || bytes.byteLength > maxBytes)
      throw socialError('POST_PHOTO_TOOLS_INVALID');
    return this.media.saveGenerated(storeId, userId, bytes);
  }

  private async savedPrice(storeId: string, access: StoreAccess, productId: string) {
    if (!this.team.canAccess(access, 'products', 'view'))
      throw new AppError('PERMISSION_DENIED', PLATFORM_ERRORS.PERMISSION_DENIED);
    const product = await this.products.getById(storeId, productId);
    const price = product.variants[0]?.pricePoisha;
    if (
      price === undefined ||
      product.readiness.some((status) => status === 'out_of_stock' || status === 'hidden') ||
      product.variants.some(({ pricePoisha }) => pricePoisha !== price)
    )
      throw socialError('POST_PHOTO_TOOLS_PRICE_UNAVAILABLE');
    return price;
  }

  private async readPhotos(storeId: string, { photoId, logoFileId }: PhotoToolsInput) {
    const ids = logoFileId ? [photoId, logoFileId] : [photoId];
    const files = await this.repository.listPostMedia(storeId, ids, this.clock.now());
    const uploads = new Map(
      files
        .filter(({ purpose }) => purpose === 'post_media')
        .map(({ id, objectKey }) => [id, objectKey]),
    );
    const [photo, logo] = await Promise.all([
      this.readPhoto(uploads.get(photoId)),
      logoFileId ? this.readPhoto(uploads.get(logoFileId)) : undefined,
    ]);
    return { photo, logo };
  }

  private async readPhoto(objectKey: string | undefined) {
    if (!objectKey) throw socialError('POST_MEDIA_NOT_FOUND');
    const stored = await this.storage.readBytes(objectKey, maxBytes);
    if (stored.kind !== 'found') throw socialError('POST_MEDIA_NOT_FOUND');
    return stored.bytes;
  }
}
