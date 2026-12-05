'use client';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useRef, useState } from 'react';

import type { ConversationResponse } from '@dakly/contracts/chats';
import { DropdownMenuItem } from '@dakly/ui/dropdown-menu';
import { RowActionsMenu } from '@dakly/ui/row-actions-menu';

import { useChatContact } from '../api/chat-contact';
import { useSessionContext } from '@/lib/session-context';

// The dialogs hold the form schemas, and zod is large, so they load when a person opens one.
const MarkNotCustomerDialog = dynamic(() =>
  import('./conversation-more-dialogs').then((m) => m.MarkNotCustomerDialog),
);
const ContactBlockDialog = dynamic(() =>
  import('./conversation-more-dialogs').then((m) => m.ContactBlockDialog),
);

type MoreAction = 'classify' | 'block' | 'unblock';

export function ConversationMoreMenu({ conversation }: { conversation: ConversationResponse }) {
  const [action, setAction] = useState<MoreAction | null>(null);
  const openAfterClose = useRef<MoreAction | null>(null);
  const { canMark, canView, blockAction } = useMoreMenuAccess(conversation);
  if (!canMark && !canView) return null;
  return (
    <>
      <RowActionsMenu
        label="More chat actions"
        onCloseAutoFocus={() => {
          const next = openAfterClose.current;
          if (!next) return;
          openAfterClose.current = null;
          // Let the menu focus its trigger before the dialog takes focus.
          setTimeout(() => setAction(next), 0);
        }}
      >
        <MoreMenuItems
          contactId={conversation.contactId}
          canMark={canMark}
          canView={canView}
          blockAction={blockAction}
          choose={(next) => {
            openAfterClose.current = next;
          }}
        />
      </RowActionsMenu>
      {action === 'classify' ? (
        <MarkNotCustomerDialog id={conversation.id} close={() => setAction(null)} />
      ) : null}
      {action && action !== 'classify' && blockAction ? (
        <ContactBlockDialog
          contactId={conversation.contactId}
          action={action}
          close={() => setAction(null)}
        />
      ) : null}
    </>
  );
}

function useMoreMenuAccess(conversation: ConversationResponse) {
  const store = useSessionContext().data?.currentStore;
  const contact = useChatContact(conversation.contactId);
  return {
    canMark: Boolean(store?.canEditChats && conversation.contactKind !== 'not_customer'),
    canView: Boolean(store?.canViewCustomers),
    blockAction: contactBlockAction(store?.canCreateCustomer, contact.data?.isBlocked),
  };
}

function MoreMenuItems({
  contactId,
  canMark,
  canView,
  blockAction,
  choose,
}: {
  contactId: string;
  canMark: boolean;
  canView: boolean;
  blockAction: 'block' | 'unblock' | null;
  choose: (action: MoreAction) => void;
}) {
  return (
    <>
      {canMark ? (
        <DropdownMenuItem onSelect={() => choose('classify')}>
          Mark as not a customer
        </DropdownMenuItem>
      ) : null}
      {canView ? (
        <DropdownMenuItem asChild>
          <Link href={`/customers/${contactId}`}>Open customer profile</Link>
        </DropdownMenuItem>
      ) : null}
      {blockAction ? (
        <DropdownMenuItem onSelect={() => choose(blockAction)}>
          {blockAction === 'block' ? 'Block' : 'Unblock'}
        </DropdownMenuItem>
      ) : null}
    </>
  );
}

function contactBlockAction(
  canEdit: boolean | undefined,
  isBlocked: boolean | undefined,
): 'block' | 'unblock' | null {
  if (!canEdit || isBlocked === undefined) return null;
  return isBlocked ? 'unblock' : 'block';
}
