import { Inject, Injectable } from '@nestjs/common';

import { messageAttachmentsSchema } from '@dakly/contracts/chats';
import { productCarouselSchema } from '@dakly/contracts/product-card';
import type { WebsiteChatCard, WebsiteChatMessage } from '@dakly/contracts/website-chat';
import type { FileStorageDriver } from '@dakly/providers/file-storage/file-storage-driver';

import { FILE_STORAGE_DRIVER } from '../platform/file-storage/file-storage.provider';
import { WebsiteVisitorHistoryRepository } from './website-visitor-history.repository';

// A visitor may keep the window open for a while, so a photo link outlives a quick send.
const PHOTO_LINK_SECONDS = 3600;

@Injectable()
export class WebsiteVisitorHistoryService {
  constructor(
    @Inject(WebsiteVisitorHistoryRepository)
    private readonly repository: WebsiteVisitorHistoryRepository,
    @Inject(FILE_STORAGE_DRIVER)
    private readonly storage: Pick<FileStorageDriver, 'createDownloadUrl'>,
  ) {}

  async list(
    storeId: string,
    input: { channelConnectionId: string; visitorId: string; after?: string; limit: number },
  ): Promise<WebsiteChatMessage[]> {
    const rows = await this.repository.list(storeId, input);
    return rows.map(({ id, authorType, body, attachments, card, createdAt }) => {
      const imageUrl = this.photoLink(attachments);
      const visibleCard = this.visibleCard(card);
      return {
        id,
        from: authorType === 'customer' ? 'visitor' : 'shop',
        text: body ?? '',
        createdAt: createdAt.toISOString(),
        ...(imageUrl ? { imageUrl } : {}),
        ...(visibleCard ? { card: visibleCard } : {}),
      };
    });
  }

  private photoLink(attachments: unknown) {
    const parsed = messageAttachmentsSchema.safeParse(attachments);
    const photo = parsed.success
      ? parsed.data.find((item) => item.kind === 'image' && item.status === 'stored')
      : undefined;
    return photo?.status === 'stored'
      ? this.storage.createDownloadUrl(photo.objectKey, PHOTO_LINK_SECONDS)
      : undefined;
  }

  // The card is drawn from what was saved with the message, so a price is the one the shop sent.
  // Button payloads stay on the server: the widget only needs the label and, for a link, the address.
  private visibleCard(card: unknown): WebsiteChatCard | undefined {
    const parsed = productCarouselSchema.safeParse(card);
    if (!parsed.success) return undefined;
    return {
      elements: parsed.data.elements.map(({ title, subtitle, imageObjectKey, buttons }) => ({
        title,
        subtitle,
        ...(imageObjectKey
          ? { imageUrl: this.storage.createDownloadUrl(imageObjectKey, PHOTO_LINK_SECONDS) }
          : {}),
        buttons: buttons.map((button) =>
          button.type === 'link'
            ? { type: 'link' as const, title: button.title, url: button.url }
            : { type: 'postback' as const, title: button.title },
        ),
      })),
    };
  }
}
