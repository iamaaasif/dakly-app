'use client';
import { Send, Sparkles, X } from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { type FormEvent, useEffect, useId, useRef, useState } from 'react';

import {
  askDaklyRequestSchema,
  type AskDaklyAnswer,
  type AssistantProductChange,
  type AssistantProductDraft,
  type AssistantProductReview,
} from '@dakly/contracts/assistant';
import { ApiError } from '@dakly/ui/api-client';
import { Button, buttonVariants } from '@dakly/ui/button';
import { cn } from '@dakly/ui/cn';
import { Input } from '@dakly/ui/input';

import { useAskDakly } from '../api/ask-dakly';
import { askSuggestions, MAX_SUGGESTIONS } from '../ask-suggestions';
import { SavedProductReview } from './saved-product-review';
import { assistantDraftHref } from '@/lib/assistant-product-draft-link';
import { handOffProductChange } from '@/lib/assistant-product-handoff';
import { useSessionContext } from '@/lib/session-context';

// A product proposal stays on its turn, so the owner can open it again after closing the page.
type ProductProposalTurn =
  | { kind: 'draft'; draft: AssistantProductDraft }
  | { kind: 'change'; change: AssistantProductChange };
export type Turn =
  | { role: 'user'; text: string }
  | {
      role: 'assistant';
      text: string;
      sources: string[];
      proposal?: ProductProposalTurn;
      productReview?: AssistantProductReview;
    };

type AskDaklyPanelProps = {
  turns: Turn[];
  onTurns: (turns: Turn[]) => void;
  onClose?: () => void;
  threadId?: string;
  onThreadId?: (id: string, creditsLeft?: number) => void;
  fullView?: boolean;
  initialCredits?: number;
};

const pageNames: Record<string, string> = {
  dashboard: 'Dashboard',
  analytics: 'Analytics',
  orders: 'Orders',
  products: 'Products',
  customers: 'All customers',
  segments: 'Segments',
  campaigns: 'Campaigns',
  automations: 'Automations',
  chats: 'Chats',
  social: 'Social hub',
};
const MAX_HISTORY = 6;

function useAskConversation({
  turns,
  onTurns,
  onClose,
  threadId,
  onThreadId,
  initialCredits,
}: AskDaklyPanelProps) {
  const [question, setQuestion] = useState('');
  const [creditsLeft, setCreditsLeft] = useState(initialCredits);
  const ask = useAskDakly();
  const router = useRouter();

  // The proposal opens a page the owner reviews; this panel saves nothing.
  function openProposal(proposal: ProductProposalTurn) {
    if (proposal.kind === 'draft') router.push(assistantDraftHref(proposal.draft));
    else {
      handOffProductChange(proposal.change);
      router.push('/products');
    }
    onClose?.();
  }

  function send(text: string) {
    const parsed = askDaklyRequestSchema.safeParse({
      question: text,
      threadId,
      history: threadId
        ? []
        : turns.slice(-MAX_HISTORY).map(({ role, text: said }) => ({ role, text: said })),
    });
    if (!parsed.success || ask.isPending) return;
    const asked: Turn[] = [...turns, { role: 'user', text: parsed.data.question }];
    onTurns(asked);
    setQuestion('');
    ask.mutate(parsed.data, {
      onSuccess: (answer) => {
        if ('creditsLeft' in answer) setCreditsLeft(answer.creditsLeft);
        const proposal = proposalOf(answer);
        const sources = answer.kind === 'answer' ? answer.sources : [];
        onTurns([...asked, { role: 'assistant', text: answer.text, sources, proposal }]);
        if (answer.threadId)
          onThreadId?.(answer.threadId, 'creditsLeft' in answer ? answer.creditsLeft : undefined);
        if (proposal) openProposal(proposal);
      },
      // The typed question comes back, so a retry is one tap.
      onError: () => {
        onTurns(turns);
        setQuestion(parsed.data.question);
      },
    });
  }

  return { question, setQuestion, creditsLeft, ask, send, openProposal };
}

export function AskDaklyPanel(props: AskDaklyPanelProps) {
  const { turns, onClose, fullView, threadId } = props;
  const titleId = useId();
  const pageName = pageNames[usePathname().split('/')[1] ?? ''];
  const { question, setQuestion, creditsLeft, ask, send, openProposal } = useAskConversation(props);
  return (
    <aside
      aria-labelledby={titleId}
      onKeyDown={(event) => !fullView && event.key === 'Escape' && onClose?.()}
      className={cn(
        'flex min-w-0 flex-col bg-surface text-text',
        fullView
          ? 'h-[min(75dvh,48rem)] rounded-lg border border-border'
          : 'fixed inset-y-0 right-0 z-50 h-dvh w-full max-w-100 border-l border-border shadow-overlay',
      )}
    >
      <PanelHeader
        titleId={titleId}
        pageName={pageName}
        onClose={onClose}
        fullView={fullView}
        threadId={threadId}
      />
      <Conversation turns={turns} ask={ask} onPick={send} onOpen={openProposal} />
      <Composer
        question={question}
        onQuestion={setQuestion}
        onSend={() => send(question)}
        isPending={ask.isPending}
        creditsLeft={creditsLeft}
      />
    </aside>
  );
}

function PanelHeader({
  titleId,
  pageName,
  onClose,
  fullView,
  threadId,
}: {
  titleId: string;
  pageName?: string;
  onClose?: () => void;
  fullView?: boolean;
  threadId?: string;
}) {
  return (
    <header className="flex shrink-0 items-center gap-3 border-b border-border px-4 py-3">
      <span
        aria-hidden="true"
        className="grid size-8 shrink-0 place-items-center rounded-md bg-primary text-on-primary"
      >
        <Sparkles size={16} />
      </span>
      <div className="min-w-0 flex-1">
        <h2 id={titleId} className="text-base font-semibold">
          Dakly AI
        </h2>
        <p className="truncate text-xs text-text-muted">
          {pageName ? `Knows you’re on ${pageName}` : 'Answers from your shop’s reports'}
        </p>
      </div>
      {!fullView && (
        <>
          <Link
            href={threadId ? `/ask-dakly?thread=${encodeURIComponent(threadId)}` : '/ask-dakly'}
            className={buttonVariants({ variant: 'secondary', size: 'sm' })}
          >
            Full view
          </Link>
          <Button variant="secondary" className="px-2" aria-label="Close" onClick={onClose}>
            <X aria-hidden="true" size={16} strokeWidth={1.75} />
          </Button>
        </>
      )}
    </header>
  );
}

function Conversation({
  turns,
  ask,
  onPick,
  onOpen,
}: {
  turns: Turn[];
  ask: ReturnType<typeof useAskDakly>;
  onPick: (text: string) => void;
  onOpen: (proposal: ProductProposalTurn) => void;
}) {
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    end.current?.scrollIntoView?.({ block: 'end' });
  }, [turns, ask.isPending]);
  return (
    <div
      role="log"
      aria-label="Conversation"
      className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 py-4"
    >
      {turns.length === 0 ? (
        <Suggestions onPick={onPick} disabled={ask.isPending} />
      ) : (
        turns.map((turn, index) => <TurnView key={index} turn={turn} onOpen={onOpen} />)
      )}
      {ask.isPending ? (
        <p role="status" className="text-sm text-text-muted">
          Reading your shop’s reports…
        </p>
      ) : null}
      {ask.error ? <AskError error={ask.error} /> : null}
      <div ref={end} />
    </div>
  );
}

type ComposerProps = {
  question: string;
  onQuestion: (text: string) => void;
  onSend: () => void;
  isPending: boolean;
  creditsLeft?: number;
};
function Composer({ question, onQuestion, onSend, isPending, creditsLeft }: ComposerProps) {
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    input.current?.focus();
  }, []);
  function submit(event: FormEvent) {
    event.preventDefault();
    onSend();
  }
  return (
    <div className="shrink-0 border-t border-border px-4 py-3">
      <form onSubmit={submit} className="flex gap-2">
        <Input
          ref={input}
          value={question}
          onChange={(event) => onQuestion(event.target.value)}
          maxLength={500}
          aria-label="Ask Dakly AI"
          placeholder="Ask in English or Bangla"
        />
        <Button
          type="submit"
          className="shrink-0 px-2"
          aria-label="Send"
          disabled={!question.trim() || isPending}
        >
          <Send aria-hidden="true" size={16} />
        </Button>
      </form>
      <p className="mt-2 text-xs text-text-muted">
        Dakly AI suggests. You approve before anything is sent.
      </p>
      {creditsLeft === undefined ? null : (
        <p className="text-xs text-text-muted">
          {creditsLeft} AI {creditsLeft === 1 ? 'credit' : 'credits'} left
        </p>
      )}
    </div>
  );
}

function Suggestions({ onPick, disabled }: { onPick: (text: string) => void; disabled: boolean }) {
  const { data } = useSessionContext();
  const store = data?.currentStore;
  const canDraftMessage = store?.canViewSocial && store.canEditSocial;
  const shown = askSuggestions.filter(({ canAsk }) => store?.[canAsk]).slice(0, MAX_SUGGESTIONS);
  if (!shown.length && !canDraftMessage) return null;
  return (
    <section aria-label="Suggested for this page" className="space-y-2">
      <h3 className="text-sm text-text-muted">Suggested for this page</h3>
      {canDraftMessage && (
        <Link
          href="/content-studio?starter=welcome"
          className={buttonVariants({ variant: 'secondary', className: 'w-full justify-start' })}
        >
          Draft a welcome message
        </Link>
      )}
      {shown.map(({ text }) => (
        <button
          key={text}
          type="button"
          disabled={disabled}
          onClick={() => onPick(text)}
          className="block w-full rounded-md border border-border bg-surface px-3 py-2 text-left text-base hover:bg-surface-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
        >
          {text}
        </button>
      ))}
    </section>
  );
}

function proposalOf(answer: AskDaklyAnswer): ProductProposalTurn | undefined {
  if (answer.kind === 'product_draft') return { kind: 'draft', draft: answer.draft };
  if (answer.kind === 'product_change') return { kind: 'change', change: answer.change };
  return undefined;
}

function TurnView({
  turn,
  onOpen,
}: {
  turn: Turn;
  onOpen: (proposal: ProductProposalTurn) => void;
}) {
  if (turn.role === 'user')
    return (
      <p className="ml-auto w-fit max-w-[85%] rounded-lg bg-inverse px-3 py-2 text-base wrap-anywhere text-on-primary">
        {turn.text}
      </p>
    );
  return (
    <div className="space-y-1">
      <p className="text-base wrap-anywhere whitespace-pre-line">{turn.text}</p>
      {turn.sources.length ? (
        <p className="text-xs text-text-muted">From {turn.sources.join(', ')}</p>
      ) : null}
      {turn.proposal ? (
        <Button variant="secondary" onClick={() => onOpen(turn.proposal!)}>
          {turn.proposal.kind === 'draft' ? 'Open the draft' : 'Open the review'}
        </Button>
      ) : null}
      {turn.productReview && <SavedProductReview products={turn.productReview} />}
    </div>
  );
}

function AskError({ error }: { error: Error }) {
  const code = error instanceof ApiError ? error.code : undefined;
  return (
    <p role="alert" className="rounded-md bg-danger-soft px-3 py-2 text-sm text-danger">
      {code === 'ASK_CREDITS_UNAVAILABLE'
        ? 'You have used all your Ask Dakly AI credits for this plan period.'
        : 'Dakly AI is busy. Try again in a minute.'}
    </p>
  );
}
