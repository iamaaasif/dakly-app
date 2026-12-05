'use client';
import Link from 'next/link';
import { useRef, useState } from 'react';
import { useForm } from 'react-hook-form';

import type { ConversationResponse, MarkNotCustomerInput } from '@dakly/contracts/chats';
import { notCustomerReasons, type SetContactBlockedInput } from '@dakly/contracts/contacts';
import { Button } from '@dakly/ui/button';
import { DropdownMenuItem } from '@dakly/ui/dropdown-menu';
import { RowActionsMenu } from '@dakly/ui/row-actions-menu';

import { useChatContact } from '../api/chat-contact';
import { useMarkNotCustomer, useSetChatContactBlocked } from '../api/conversation-actions';
import { SessionDialog } from '@/components/session-dialog';
import { formError } from '@/lib/form-error';
import { lazyZodResolver } from '@/lib/lazy-zod-resolver';
import { useSessionContext } from '@/lib/session-context';

const reasonLabels: Record<MarkNotCustomerInput['reason'], string> = {
  supplier: 'Supplier',
  courier: 'Courier',
  friend_or_family: 'Friend or family',
  job_seeker: 'Job seeker',
  spam: 'Spam',
  other: 'Other',
};

const blockResolver = lazyZodResolver(() =>
  import('@dakly/contracts/contacts').then((m) => m.setContactBlockedSchema),
);
const markResolver = lazyZodResolver(() =>
  import('@dakly/contracts/chats').then((m) => m.markNotCustomerSchema),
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

function ContactBlockDialog({
  contactId,
  action,
  close,
}: {
  contactId: string;
  action: 'block' | 'unblock';
  close: () => void;
}) {
  const update = useSetChatContactBlocked(contactId);
  const blocking = action === 'block';
  const form = useForm<SetContactBlockedInput>({
    resolver: blockResolver,
    defaultValues: { isBlocked: blocking },
  });
  const submit = form.handleSubmit(async (values) => {
    try {
      await update.mutateAsync(values);
      close();
    } catch (error) {
      formError(error, form.setError);
    }
  });
  const error = form.formState.errors.root;
  return (
    <SessionDialog
      title={blocking ? 'Block contact?' : 'Unblock contact?'}
      open
      closeDisabled={update.isPending}
      onClose={close}
    >
      <form onSubmit={submit} className="space-y-4">
        <p className="text-sm text-text-muted">
          {blocking
            ? 'Dakly will stop sending messages to this contact.'
            : 'Remove the block on this contact.'}
        </p>
        {error ? (
          <p role="alert" className="text-sm text-danger">
            {error.message}
          </p>
        ) : null}
        <div className="flex justify-end gap-2 border-t border-border pt-4">
          <Button type="button" variant="secondary" onClick={close} disabled={update.isPending}>
            Cancel
          </Button>
          <Button
            type="submit"
            loading={update.isPending}
            variant={blocking ? 'danger' : 'primary'}
          >
            {blocking ? 'Block' : 'Unblock'}
          </Button>
        </div>
      </form>
    </SessionDialog>
  );
}

function MarkNotCustomerDialog({ id, close }: { id: string; close: () => void }) {
  const mark = useMarkNotCustomer(id);
  const form = useForm<MarkNotCustomerInput>({ resolver: markResolver });
  const submit = form.handleSubmit(async (values) => {
    try {
      await mark.mutateAsync(values);
      close();
    } catch (error) {
      formError(error, form.setError);
    }
  });
  const errors = form.formState.errors;
  return (
    <SessionDialog
      title="Mark as not a customer"
      open
      closeDisabled={mark.isPending}
      onClose={close}
    >
      <form onSubmit={submit} className="space-y-4">
        <p className="text-sm text-text-muted">Dakly does not send offers to this contact.</p>
        <fieldset disabled={mark.isPending} className="space-y-2">
          <legend className="mb-2 text-sm font-medium">Reason</legend>
          {notCustomerReasons.map((reason) => (
            <label key={reason} className="flex items-center gap-2 text-sm">
              <input type="radio" value={reason} {...form.register('reason')} />
              {reasonLabels[reason]}
            </label>
          ))}
        </fieldset>
        {errors.reason ? (
          <p role="alert" className="text-sm text-danger">
            Choose a reason.
          </p>
        ) : null}
        {errors.root ? (
          <p role="alert" className="text-sm text-danger">
            {errors.root.message}
          </p>
        ) : null}
        <div className="flex justify-end gap-2 border-t border-border pt-4">
          <Button type="button" variant="secondary" onClick={close} disabled={mark.isPending}>
            Cancel
          </Button>
          <Button type="submit" loading={mark.isPending}>
            Mark as not a customer
          </Button>
        </div>
      </form>
    </SessionDialog>
  );
}
