'use client';
import { useQueryClient } from '@tanstack/react-query';
import { ShoppingBag } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import {
  FormProvider,
  useForm,
  type UseFormReturn,
  useFormContext,
  useWatch,
} from 'react-hook-form';

import type { ConversationResponse } from '@dakly/contracts/chats';
import type {
  CreateConversationOrderInput,
  CreateConversationOrderValues,
} from '@dakly/contracts/orders';
import { Button } from '@dakly/ui/button';

import { chatsKeys } from '../api/chats-keys';
import { MakeOrderFields } from './make-order-fields';
import { lazyZodResolver } from '@/lib/lazy-zod-resolver';
import { useCreateOrder } from '@/lib/order-entry/create-order';
import { useStoreRequest } from '@/lib/store-request';

const orderFormResolver = lazyZodResolver(() =>
  import('@dakly/contracts/orders').then((m) => m.createConversationOrderFormSchema),
);

type MakeOrderFormProps = {
  conversation: ConversationResponse;
  contactPhone: string | null;
  onAskMissing?: (text: string) => boolean;
};

// A masked phone has an X in it and cannot be saved as the delivery number.
const fullPhone = (phone: string | null) => (phone && /^\d+$/.test(phone) ? phone : '');

// The contact loads after the form mounts; fill the number unless staff already typed one.
function useFillPhone(
  form: UseFormReturn<CreateConversationOrderValues, undefined, CreateConversationOrderInput>,
  contactPhone: string | null,
) {
  useEffect(() => {
    const phone = fullPhone(contactPhone);
    if (phone && !form.getValues('recipient.phone')) form.setValue('recipient.phone', phone);
  }, [contactPhone, form]);
}

export function MakeOrderForm({ conversation, contactPhone, onAskMissing }: MakeOrderFormProps) {
  const client = useQueryClient();
  const { contextTag } = useStoreRequest();
  const create = useCreateOrder<CreateConversationOrderInput>(
    `/conversations/${conversation.id}/orders`,
  );
  const form = useForm<CreateConversationOrderValues, undefined, CreateConversationOrderInput>({
    resolver: orderFormResolver,
    defaultValues: {
      recipient: {
        name: conversation.contactName ?? '',
        phone: fullPhone(contactPhone),
        address: '',
        areaId: 0,
        isBuyer: true,
      },
      items: [{ variantId: '', quantity: 1, lineDiscountPoisha: 0 }],
    },
  });
  useFillPhone(form, contactPhone);
  const [placed, setPlaced] = useState<{ id: string; number: number } | null>(null);
  const busy = create.isPending || create.mustRetry;
  const save = (input: CreateConversationOrderInput) =>
    create.mutate(input, {
      onSuccess: (order) => {
        setPlaced({ id: order.id, number: order.number });
        form.reset();
        void client.invalidateQueries({
          queryKey: chatsKeys.messages(contextTag, conversation.id),
        });
      },
    });
  return (
    <FormProvider {...form}>
      <form
        aria-label="Make an order"
        className="space-y-3 border-t border-border p-4"
        onSubmit={(event) => {
          if (!create.mustRetry) return void form.handleSubmit(save)(event);
          event.preventDefault();
          if (create.variables) save(create.variables);
        }}
      >
        <h3 className="text-sm font-semibold tracking-wide text-text-muted uppercase">
          Make an order
        </h3>
        <fieldset disabled={busy} className="space-y-3">
          <MakeOrderFields />
          {onAskMissing ? <AskForMissingDetails onDraft={onAskMissing} /> : null}
        </fieldset>
        <MakeOrderFooter
          placed={placed}
          create={create}
          busy={busy}
          onConfirm={form.handleSubmit((input) => save({ ...input, confirm: true }))}
        />
      </form>
    </FormProvider>
  );
}

function AskForMissingDetails({ onDraft }: { onDraft: (text: string) => boolean }) {
  const { control } = useFormContext<CreateConversationOrderValues>();
  const recipient = useWatch({ control, name: 'recipient' });
  const items = useWatch({ control, name: 'items' });
  const [draftTooLong, setDraftTooLong] = useState(false);
  const missing = [
    !recipient.name.trim() && 'প্রাপকের নাম',
    !recipient.phone.trim() && 'ফোন নম্বর',
    !recipient.address.trim() && 'ডেলিভারির ঠিকানা',
    !recipient.areaId && 'জেলা',
    items.some(({ variantId }) => !variantId) && 'পণ্য ও সাইজ',
    items.some(({ quantity }) => !quantity) && 'পরিমাণ',
  ].filter(Boolean);
  return (
    <div>
      <Button
        type="button"
        variant="secondary"
        className="w-full"
        disabled={missing.length === 0}
        onClick={() =>
          setDraftTooLong(!onDraft(`অর্ডারটি নিতে দয়া করে ${missing.join(', ')} জানাবেন।`))
        }
      >
        Ask customer for missing details
      </Button>
      {draftTooLong ? (
        <p role="alert" className="mt-2 text-danger">
          Shorten the reply draft and try again.
        </p>
      ) : null}
    </div>
  );
}

type MakeOrderFooterProps = {
  placed: { id: string; number: number } | null;
  create: ReturnType<typeof useCreateOrder<CreateConversationOrderInput>>;
  busy: boolean;
  onConfirm: () => void;
};

function MakeOrderFooter({ placed, create, busy, onConfirm }: MakeOrderFooterProps) {
  return (
    <>
      {placed ? (
        <p role="status">
          Order #{placed.number} created.{' '}
          <Link href={`/orders?selected=${placed.id}`} className="text-action underline">
            Open order
          </Link>
        </p>
      ) : null}
      {create.error ? (
        <p role="alert" className="text-danger">
          {create.mustRetry
            ? 'Could not confirm the save. Retry with the same order details.'
            : create.error.message}
        </p>
      ) : null}
      <div className="flex flex-col gap-2">
        <Button type="submit" loading={create.isPending} className="w-full">
          <ShoppingBag aria-hidden="true" size={16} />
          {create.mustRetry ? 'Try again' : 'Create order'}
        </Button>
        <Button type="button" variant="secondary" disabled={busy} onClick={onConfirm}>
          Create and confirm
        </Button>
      </div>
    </>
  );
}
