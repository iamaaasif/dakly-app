import { Inject, Injectable } from '@nestjs/common';
import { z } from 'zod';

import {
  WEBSITE_CHAT_PHOTO_MAX_BYTES,
  WEBSITE_CHAT_PHOTO_TYPES,
  type WebsiteChatUpload,
  type WebsiteChatUploadInput,
} from '@dakly/contracts/website-chat';
import type { FileStorageDriver } from '@dakly/providers/file-storage/file-storage-driver';

import { RateLimiter } from '../platform/cache/rate-limiter';
import { ValkeyClient } from '../platform/cache/valkey-client';
import { newId } from '../platform/database/new-id';
import { FILE_STORAGE_DRIVER } from '../platform/file-storage/file-storage.provider';
import { matchesImageType } from './image-signature';
import type { VisitorIdentity } from './visitor-tokens';
import { chatError } from './website-chat.errors';

const UPLOAD_LINK_SECONDS = 300;
// A photo not attached to a message within this time is forgotten; its object stays in the shop's
// folder until the retention purge.
const UPLOAD_CLAIM_SECONDS = 3600;
const UPLOADS_PER_VISITOR_PER_HOUR = 10;
const UPLOADS_PER_STORE_PER_HOUR = 300;
// A visitor who was never challenged can send a few photos; more than this needs the bot check.
const UNVERIFIED_UPLOADS_PER_VISITOR_PER_HOUR = 3;

const declaredSchema = z.object({
  contentType: z.enum(WEBSITE_CHAT_PHOTO_TYPES),
  sizeBytes: z.number().int().positive(),
});

export type VisitorPhoto = { objectKey: string; contentType: string; sizeBytes: number };

// Photos from a visitor, such as a payment screenshot. The browser uploads straight to storage with
// a link signed for one type and size; nothing is trusted until a message claims it and the bytes
// are checked here.
@Injectable()
export class WebsiteVisitorUploadsService {
  constructor(
    @Inject(ValkeyClient) private readonly valkey: ValkeyClient,
    @Inject(RateLimiter) private readonly limiter: RateLimiter,
    @Inject(FILE_STORAGE_DRIVER) private readonly storage: FileStorageDriver,
  ) {}

  // A visitor who has not passed the bot check gets a few photos, so a script cannot fill the bucket.
  async presign(
    { storeId, visitorId }: VisitorIdentity,
    input: WebsiteChatUploadInput,
  ): Promise<WebsiteChatUpload> {
    if (!(await this.valkey.connection.exists(`website-chat:verified:${visitorId}`))) {
      const unverified = await this.limiter.consume(
        `website-chat:upload-unverified:${visitorId}`,
        UNVERIFIED_UPLOADS_PER_VISITOR_PER_HOUR,
        3600,
      );
      if (!unverified.allowed) throw chatError('WEBSITE_CHAT_BOT_CHECK_FAILED');
    }
    await this.limit(`website-chat:upload:${visitorId}`, UPLOADS_PER_VISITOR_PER_HOUR);
    await this.limit(`website-chat:upload-store:${storeId}`, UPLOADS_PER_STORE_PER_HOUR);
    const uploadId = newId();
    await this.valkey.connection.set(
      claimKey(visitorId, uploadId),
      JSON.stringify(input),
      'EX',
      UPLOAD_CLAIM_SECONDS,
    );
    return {
      uploadId,
      uploadUrl: this.storage.createUploadUrl(
        objectKey(storeId, visitorId, uploadId),
        UPLOAD_LINK_SECONDS,
        input,
      ),
      expiresInSeconds: UPLOAD_LINK_SECONDS,
    };
  }

  // Each id must have been issued to this visitor, the object must be what was declared, and its
  // first bytes must match the type. A bad object is deleted. Claiming twice is allowed, so a
  // retried send finds its photos again.
  async claim(identity: VisitorIdentity, uploadIds: string[]): Promise<VisitorPhoto[]> {
    const photos: VisitorPhoto[] = [];
    for (const uploadId of uploadIds) photos.push(await this.claimOne(identity, uploadId));
    return photos;
  }

  private async claimOne({ storeId, visitorId }: VisitorIdentity, uploadId: string) {
    const stored = await this.valkey.connection.get(claimKey(visitorId, uploadId));
    const parsed = declaredSchema.safeParse(stored ? JSON.parse(stored) : undefined);
    if (!parsed.success) throw chatError('WEBSITE_CHAT_UPLOAD_INVALID');
    const declared = parsed.data;
    // The key is rebuilt from the token, never read back, so a claim cannot point outside this
    // visitor's folder.
    const key = objectKey(storeId, visitorId, uploadId);
    const metadata = await this.storage.getObjectMetadata(key);
    const file = await this.storage.readBytes(key, WEBSITE_CHAT_PHOTO_MAX_BYTES);
    const isValid =
      metadata?.contentType === declared.contentType &&
      metadata.sizeBytes === declared.sizeBytes &&
      file.kind === 'found' &&
      matchesImageType(file.bytes, declared.contentType);
    if (!isValid) {
      await this.storage.deleteObject(key);
      throw chatError('WEBSITE_CHAT_UPLOAD_INVALID');
    }
    return { objectKey: key, contentType: declared.contentType, sizeBytes: declared.sizeBytes };
  }

  private async limit(key: string, limit: number) {
    if (!(await this.limiter.consume(key, limit, 3600)).allowed)
      throw chatError('WEBSITE_CHAT_RATE_LIMITED');
  }
}

const claimKey = (visitorId: string, uploadId: string) =>
  `website-chat:upload-claim:${visitorId}:${uploadId}`;
const objectKey = (storeId: string, visitorId: string, uploadId: string) =>
  `stores/${storeId}/website-chat/${visitorId}/${uploadId}`;
