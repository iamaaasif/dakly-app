import { LockKeyhole } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';

import type { AiCreditPacksResponse, AiCreditPurchase } from '@dakly/contracts/ai-credits';
import { formatCount, formatMoney } from '@dakly/contracts/money';
import { takaInput } from '@dakly/contracts/products';
import { ApiError } from '@dakly/ui/api-client';
import { Button } from '@dakly/ui/button';
import { Input } from '@dakly/ui/input';
import { Label } from '@dakly/ui/label';
import { QueryError } from '@dakly/ui/query-error';
import { Skeleton } from '@dakly/ui/skeleton';

import { useCreditPacks, useCreditQuote } from '../api/ai-credit-purchases';
import { CreditConfirmation } from './credit-confirmation';
import { useSessionContext } from '@/lib/session-context';

export function CreditTopUp({ available }: { available: boolean }) {
  if (!available)
    return (
      <section id="add-ai-credits" className="border-t border-border pt-4">
        <CreditPurchasesUnavailable />
      </section>
    );
  return <CreditCatalogue />;
}

function CreditPurchasesUnavailable() {
  return <p className="text-sm text-text-muted">AI credit purchases are not available yet.</p>;
}

function CreditCatalogue() {
  const packs = useCreditPacks();
  const context = useSessionContext();
  const unavailable = packs.error instanceof ApiError && packs.error.status === 404;
  return (
    <section id="add-ai-credits" className="space-y-3 border-t border-border pt-4">
      <h2 className="text-base font-semibold">Add AI credits</h2>
      {unavailable && <CreditPurchasesUnavailable />}
      {packs.isError && !unavailable && (
        <QueryError message="Could not load credit packs." onRetry={() => void packs.refetch()} />
      )}
      {!packs.isError && !packs.data && <Skeleton className="h-24 w-full" />}
      {packs.data &&
        (hasCreditOptions(packs.data) ? (
          <CreditPacks key={context.data?.contextTag} catalogue={packs.data} />
        ) : (
          <p className="text-sm text-text-muted">No credit packs are available.</p>
        ))}
    </section>
  );
}

function CreditPacks({ catalogue }: { catalogue: AiCreditPacksResponse }) {
  const [selection, setSelection] = useState(catalogue.packs[0]?.id ?? '');
  const [amount, setAmount] = useState('');
  const quote = useCreditQuote();
  const router = useRouter();
  const selected = catalogue.packs.find(({ id }) => id === selection);
  const parsed = takaInput.safeParse(amount.trim());
  const request = selected
    ? { packId: selected.id }
    : customCreditRequest(selection, parsed, catalogue.custom);
  const nagadAvailable = catalogue.gateways.includes('nagad');
  const canQuote = nagadAvailable && request;

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        event.stopPropagation();
        if (canQuote) quote.mutate(canQuote);
      }}
    >
      <fieldset disabled={quote.isPending} className="space-y-3">
        <legend className="sr-only">Choose AI credits</legend>
        <PackFields {...{ catalogue, amount, setAmount, selection, setSelection }} />
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-md bg-surface-muted p-3">
          <p className="text-sm font-medium">
            {selected
              ? `${formatCount(selected.credits)} AI credits`
              : 'Review the quote for your total.'}
          </p>
          <Button
            type="submit"
            size="sm"
            loading={quote.isPending}
            disabled={!canQuote}
            className="bg-primary hover:bg-primary-hover"
          >
            <LockKeyhole size={14} aria-hidden="true" />
            Review top-up
          </Button>
        </div>
        {!nagadAvailable && (
          <p className="text-sm text-text-muted">Nagad checkout is unavailable.</p>
        )}
        {quote.error && (
          <p role="alert" className="text-sm text-danger">
            {quote.error.message}
          </p>
        )}
      </fieldset>
      {quote.data && (
        <CreditConfirmation
          quote={quote.data}
          onClose={quote.reset}
          onPurchase={(purchase) => openCheckout(purchase, router.push)}
        />
      )}
    </form>
  );
}

function PackOption({
  value,
  selected,
  title,
  detail,
  onSelect,
}: {
  value: string;
  selected: string;
  title: string;
  detail: string;
  onSelect: (value: string) => void;
}) {
  return (
    <label className="relative block cursor-pointer rounded-lg border border-border p-3 text-sm has-checked:border-primary has-checked:bg-primary-soft has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-focus">
      <input
        type="radio"
        name="credit-pack"
        checked={selected === value}
        onChange={() => onSelect(value)}
        className="sr-only"
      />
      <span className="block pr-5 font-semibold">{title}</span>
      <span className="mt-1 block text-text-secondary">{detail}</span>
      {selected === value && (
        <span
          className="absolute top-3 right-3 size-3.5 rounded-full border-4 border-primary"
          aria-hidden="true"
        />
      )}
    </label>
  );
}

function PackFields({
  catalogue,
  amount,
  setAmount,
  selection,
  setSelection,
}: {
  catalogue: AiCreditPacksResponse;
  amount: string;
  selection: string;
  setAmount: (value: string) => void;
  setSelection: (value: string) => void;
}) {
  return (
    <>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {catalogue.packs.map((pack) => (
          <PackOption
            key={pack.id}
            value={pack.id}
            selected={selection}
            onSelect={setSelection}
            title={formatMoney(pack.pricePoisha)}
            detail={`${formatCount(pack.credits)} credits`}
          />
        ))}
        {catalogue.custom && (
          <PackOption
            value=""
            selected={selection}
            onSelect={setSelection}
            title="Enter your own amount"
            detail="Custom credits"
          />
        )}
      </div>
      {selection === '' && catalogue.custom && (
        <div className="rounded-md border border-border bg-surface-muted p-3">
          <Label htmlFor="credit-amount">How much do you want to pay?</Label>
          <Input
            id="credit-amount"
            className="mt-2 max-w-48"
            inputMode="decimal"
            value={amount}
            onChange={(event) => setAmount(event.target.value)}
            aria-describedby="credit-amount-hint"
          />
          <p id="credit-amount-hint" className="mt-2 text-xs text-text-muted">
            Amount in taka. {formatMoney(catalogue.custom.minPoisha)} to{' '}
            {formatMoney(catalogue.custom.maxPoisha)}. Every{' '}
            {formatMoney(catalogue.custom.stepPoisha)} gives you{' '}
            {formatCount(catalogue.custom.creditsPerStep)} AI credits.
          </p>
        </div>
      )}
    </>
  );
}

function customCreditRequest(
  selection: string,
  amount: ReturnType<typeof takaInput.safeParse>,
  custom: AiCreditPacksResponse['custom'],
) {
  if (selection || !custom || !amount.success) return null;
  const { minPoisha, maxPoisha, stepPoisha } = custom;
  if (amount.data < minPoisha || amount.data > maxPoisha) return null;
  if (amount.data % stepPoisha !== 0) return null;
  return { amountPoisha: amount.data };
}

function openCheckout(purchase: AiCreditPurchase, navigate: (path: string) => void) {
  if (purchase.redirectUrl && purchase.status === 'pending') {
    window.location.assign(purchase.redirectUrl);
    return;
  }
  navigate(`/billing/ai-credits/${purchase.id}`);
}

function hasCreditOptions(catalogue: AiCreditPacksResponse) {
  return catalogue.packs.length > 0 || Boolean(catalogue.custom);
}
