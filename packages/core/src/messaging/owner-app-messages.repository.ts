import { Inject, Injectable } from '@nestjs/common';

import { messages } from '@dakly/db/schema/chats';

import { TenantDatabase } from '../platform/database/tenant-database';

@Injectable()
export class OwnerAppMessagesRepository {
  constructor(@Inject(TenantDatabase) private readonly database: TenantDatabase) {}

  // Meta may deliver the same echo twice; the unique external id makes the second one a no-op.
  async insert(
    storeId: string,
    message: {
      conversationId: string;
      identityId: string;
      externalId: string;
      body: string;
      sentAt: Date;
    },
  ) {
    const [inserted] = await this.database.forStore(storeId, (tx) =>
      tx
        .insert(messages)
        .values({
          storeId,
          conversationId: message.conversationId,
          direction: 'out',
          authorType: 'user',
          kind: 'text',
          body: message.body,
          externalId: message.externalId,
          recipientIdentityId: message.identityId,
          sendCategory: 'staff_reply',
          status: 'sent',
          sourceType: 'owner_app',
          sentAt: message.sentAt,
          createdAt: message.sentAt,
        })
        .onConflictDoNothing()
        .returning({ id: messages.id }),
    );
    return inserted;
  }
}
