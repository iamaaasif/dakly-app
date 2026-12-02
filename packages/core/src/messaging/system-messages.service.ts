import { Inject, Injectable } from '@nestjs/common';

import { messagingError } from './messaging.errors';
import { SystemMessagesRepository } from './system-messages.repository';

@Injectable()
export class SystemMessagesService {
  constructor(
    @Inject(SystemMessagesRepository) private readonly repository: SystemMessagesRepository,
  ) {}

  async append(
    storeId: string,
    input: { conversationId: string; contactId: string; body: string; createdAt: Date },
  ): Promise<void> {
    if (!(await this.repository.append(storeId, input)))
      throw messagingError('CONVERSATION_NOT_FOUND');
  }
}
