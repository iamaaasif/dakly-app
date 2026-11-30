import { Inject, Injectable } from '@nestjs/common';
import sharp from 'sharp';
import { z } from 'zod';

import type { GeneratePostPictureInput, PostPictureResponse } from '@dakly/contracts/post-picture';
import type { StoreAccess } from '@dakly/contracts/team';
import type { BackgroundRemover } from '@dakly/providers/background/background-remover';
import type { FileStorageDriver } from '@dakly/providers/file-storage/file-storage-driver';

import { AiService } from '../ai/ai.service';
import { AppError, PLATFORM_ERRORS } from '../platform/errors/app-error';
import { FILE_STORAGE_DRIVER } from '../platform/file-storage/file-storage.provider';
import { ProductMediaService } from '../products/product-media.service';
import { ProductsService } from '../products/products.service';
import { PostMediaService } from '../social/post-media.service';
import { TeamService } from '../team/team.service';
import { UsageService } from '../usage/usage.service';
import { BACKGROUND_REMOVER } from './background-remover.provider';
import { composeProduct, usableCutOut } from './post-picture-compose';
import { drawOverlay, overlayText } from './post-picture-overlay';
import { postPictureCheck, postPicturePrompt, postPictureVersion } from './post-picture.prompt';
import { postPictureError, postPictureFailure } from './post-pictures.errors';

// Placeholder weight until docs/plans/ai-credit-pricing.md prices pictures.
export const POST_PICTURE_CONTENT_UNITS = 4;
const PRODUCT_PHOTO_MAX_BYTES = 10 * 1024 * 1024;
// One more try when the first background carries writing of its own.
const MAX_DRAWS = 2;

const checkSchema = z.object({ containsWriting: z.boolean() });

@Injectable()
export class PostPicturesService {
  constructor(
    @Inject(AiService) private readonly ai: AiService,
    @Inject(ProductsService) private readonly products: ProductsService,
    @Inject(ProductMediaService) private readonly productMedia: ProductMediaService,
    @Inject(PostMediaService) private readonly media: PostMediaService,
    @Inject(TeamService) private readonly team: TeamService,
    @Inject(UsageService) private readonly usage: UsageService,
    @Inject(FILE_STORAGE_DRIVER) private readonly storage: FileStorageDriver,
    @Inject(BACKGROUND_REMOVER) private readonly remover: BackgroundRemover,
  ) {}

  // Every generation starts from the product's own photo, so regenerating and changing by prompt
  // are the same call: the owner's changes so far are sent each time.
  async generate(
    storeId: string,
    userId: string,
    access: StoreAccess,
    input: GeneratePostPictureInput,
  ): Promise<PostPictureResponse> {
    if (!this.team.canAccess(access, 'products', 'view'))
      throw new AppError('PERMISSION_DENIED', PLATFORM_ERRORS.PERMISSION_DENIED);
    const [product, file] = await Promise.all([
      this.products.getById(storeId, input.productId),
      this.productMedia.firstPhotoFile(storeId, input.productId),
    ]);
    if (!file) throw postPictureError('POST_PICTURE_NO_PHOTO');
    if (!(await this.usage.hasAllowance(storeId, 'ai_content', POST_PICTURE_CONTENT_UNITS)))
      throw postPictureError('POST_PICTURE_CREDITS_UNAVAILABLE');

    const source = await this.readSource(file.objectKey);
    const mask = await this.remover.foregroundMask(source.bytes);
    const cutOut = mask && usableCutOut(mask);
    if (!cutOut) throw postPictureError('POST_PICTURE_CUTOUT_FAILED');
    const drawn = await this.drawAccepted(storeId, input);
    const staged = await composeProduct(drawn.bytes, source.bytes, cutOut);
    const picture = await drawOverlay(
      staged,
      input.style,
      overlayText({
        language: input.language,
        name: product.name,
        pricePoisha: uniformPrice(product.variants),
        discountPercent: input.discountPercent,
      }),
    );
    // Saved before it is charged: a failed save then costs the shop nothing, and a failed charge
    // leaves only an unused file.
    const saved = await this.media.saveGenerated(storeId, userId, picture);
    await this.charge(storeId, drawn.aiRunId);
    return saved;
  }

  private async readSource(objectKey: string) {
    const stored = await this.storage.readBytes(objectKey, PRODUCT_PHOTO_MAX_BYTES);
    const source = stored.kind === 'found' ? await preparePhoto(stored.bytes) : undefined;
    if (!source) throw postPictureError('POST_PICTURE_PHOTO_UNREADABLE');
    return source;
  }

  private async drawAccepted(storeId: string, input: GeneratePostPictureInput) {
    const prompt = postPicturePrompt(input.style, input.instructions);
    for (let attempt = 0; attempt < MAX_DRAWS; attempt += 1) {
      const result = await this.ai.generateImage(storeId, {
        prompt,
        promptVersion: postPictureVersion,
      });
      if (result.kind === 'failure') throw postPictureFailure(result.code);
      if (await this.passesCheck(storeId, result.image))
        return { bytes: result.image.bytes, aiRunId: result.aiRunId };
    }
    throw postPictureError('POST_PICTURE_REJECTED');
  }

  // Billed only for a picture that is accepted and saved.
  private async charge(storeId: string, aiRunId: string) {
    try {
      await this.usage.consume(storeId, {
        unit: 'ai_content',
        reference: `post-picture:${aiRunId}`,
        quantity: POST_PICTURE_CONTENT_UNITS,
      });
    } catch (error) {
      if (error instanceof AppError && error.code === 'USAGE_ALLOWANCE_EXCEEDED')
        throw postPictureError('POST_PICTURE_CREDITS_UNAVAILABLE');
      throw error;
    }
  }

  // A background that cannot be checked is not used: the model's word on its own work is not
  // enough to put writing on a shop's page.
  private async passesCheck(
    storeId: string,
    picture: { contentType: string; bytes: Uint8Array },
  ): Promise<boolean> {
    const result = await this.ai.run(storeId, {
      purpose: 'check_post_picture',
      tier: 'vision',
      prompt: { version: postPictureCheck.version, instructions: postPictureCheck.instructions },
      input: 'Check the picture.',
      images: [picture],
      output: checkSchema,
    });
    return result.kind === 'output' && !result.output.containsWriting;
  }
}

// The photo is turned upright and kept to a size the cut-out and the picture work with.
async function preparePhoto(bytes: Uint8Array) {
  try {
    const jpeg = await sharp(bytes)
      .rotate()
      .resize({ width: 1024, height: 1024, fit: 'inside', withoutEnlargement: true })
      .flatten({ background: '#ffffff' })
      .jpeg({ quality: 90 })
      .toBuffer();
    return { contentType: 'image/jpeg', bytes: new Uint8Array(jpeg) };
  } catch {
    return undefined;
  }
}

function uniformPrice(variants: { pricePoisha: number }[]): number | undefined {
  const first = variants[0]?.pricePoisha;
  return first && variants.every(({ pricePoisha }) => pricePoisha === first) ? first : undefined;
}
