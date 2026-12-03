import { Inject, Injectable, Logger } from '@nestjs/common';

import { Clock } from '../platform/clock';
import { StoresService } from '../stores/stores.service';
import { VisitorStreamService, type VisitorSignal } from '../visitor-stream/visitor-stream.service';
import { WebsiteVisitorHistoryRepository } from './website-visitor-history.repository';

// What a shop does in a website chat, told to the visitor's open widget. The reply itself is saved
// first, so a failed signal costs nothing: the widget reads the chat again when it reconnects.
@Injectable()
export class WebsiteVisitorSignalsService {
  private readonly logger = new Logger(WebsiteVisitorSignalsService.name);

  constructor(
    @Inject(WebsiteVisitorHistoryRepository)
    private readonly history: WebsiteVisitorHistoryRepository,
    @Inject(VisitorStreamService) private readonly stream: VisitorStreamService,
    @Inject(Clock) private readonly clock: Clock,
    @Inject(StoresService) private readonly stores: StoresService,
  ) {}

  replyDelivered(storeId: string, visitorId: string, messageId: string) {
    return this.tell(storeId, visitorId, { kind: 'message', messageId });
  }

  // Only website chats have a visitor to tell; any other conversation is ignored.
  async agentTyping(storeId: string, conversationId: string, isTyping: boolean) {
    const visitorId = await this.history.visitorOfConversation(storeId, conversationId);
    if (visitorId) await this.tell(storeId, visitorId, { kind: 'typing', isTyping });
  }

  async chatSeen(storeId: string, conversationId: string) {
    const visitorId = await this.history.visitorOfConversation(storeId, conversationId);
    if (visitorId)
      await this.tell(storeId, visitorId, { kind: 'seen', seenAt: this.clock.now().toISOString() });
  }

  private async tell(storeId: string, visitorId: string, signal: VisitorSignal) {
    try {
      if (await this.stores.isSuspended(storeId)) return;
      await this.stream.publish(storeId, visitorId, signal);
    } catch (error) {
      this.logger.warn(`Visitor signal failed: ${error instanceof Error ? error.name : 'unknown'}`);
    }
  }
}
