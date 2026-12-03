'use client';
import { zodResolver } from '@hookform/resolvers/zod';
import Link from 'next/link';
import { useRef, useState } from 'react';
import { useForm } from 'react-hook-form';

import {
  markNotCustomerSchema,
  type ConversationResponse,
  type MarkNotCustomerInput,
} from '@dakly/contracts/chats';
import { notCustomerReasons } from '@dakly/contracts/contacts';
import { Button } from '@dakly/ui/button';
import { DropdownMenuItem } from '@dakly/ui/dropdown-menu';
import { RowActionsMenu } from '@dakly/ui/row-actions-menu';

import { useMarkNotCustomer } from '../api/conversation-actions';
import { SessionDialog } from '@/components/session-dialog';
import { formError } from '@/lib/form-error';
import { useSessionContext } from '@/lib/session-context';

const reasonLabels: Record<MarkNotCustomerInput['reason'], string> = {
  supplier: 'Supplier',
  courier: 'Courier',
  friend_or_family: 'Friend or family',
  job_seeker: 'Job seeker',
  spam: 'Spam',
  other: 'Other',
};

export function ConversationMoreMenu({ conversation }: { conversation: ConversationResponse }) {
  const [marking, setMarking] = useState(false);
  const openAfterClose = useRef(false);
  const store = useSessionContext().data?.currentStore;
  const canMark = store?.canEditChats && conversation.contactKind !== 'not_customer';
  const canView = store?.canViewCustomers;
  if (!canMark && !canView) return null;
  return (
    <>
      <RowActionsMenu
        label="More chat actions"
        onCloseAutoFocus={() => {
          if (!openAfterClose.current) return;
          openAfterClose.current = false;
          // Let the menu focus its trigger before the dialog takes focus.
          setTimeout(() => setMarking(true), 0);
        }}
      >
        {canMark ? (
          <DropdownMenuItem
            onSelect={() => {
              openAfterClose.current = true;
            }}
          >
            Mark as not a customer
          </DropdownMenuItem>
        ) : null}
        {canView ? (
          <DropdownMenuItem asChild>
            <Link href={`/customers/${conversation.contactId}`}>Open customer profile</Link>
          </DropdownMenuItem>
        ) : null}
      </RowActionsMenu>
      {marking ? (
        <MarkNotCustomerDialog id={conversation.id} close={() => setMarking(false)} />
      ) : null}
    </>
  );
}

function MarkNotCustomerDialog({ id, close }: { id: string; close: () => void }) {
  const mark = useMarkNotCustomer(id);
  const form = useForm<MarkNotCustomerInput>({ resolver: zodResolver(markNotCustomerSchema) });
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
