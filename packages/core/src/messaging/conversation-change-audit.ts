import type { AuditEntry } from '@dakly/contracts/audit';

import type { AuditService } from '../audit/audit.service';
import type { ConversationRow } from './inbox-responses';

export async function recordConversationChange(
  audit: AuditService,
  storeId: string,
  actor: AuditEntry['actor'],
  { before, after }: { before: ConversationRow; after: ConversationRow },
) {
  await audit.record(storeId, {
    actor,
    action: 'conversation.updated',
    entityType: 'conversation',
    entityId: after.id,
    after: {
      changedFields: (
        [
          'status',
          'responder',
          'assigneeUserId',
          'aiResumesAt',
          'handoverReason',
          'handedOverAt',
        ] as const
      ).filter((field) => {
        const previous = before[field];
        const current = after[field];
        return previous instanceof Date && current instanceof Date
          ? previous.getTime() !== current.getTime()
          : previous !== current;
      }),
    },
  });
}
