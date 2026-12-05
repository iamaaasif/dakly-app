import { ChevronLeft, EllipsisVertical, Paperclip, Send, Smile, UserRound } from 'lucide-react';
import Link from 'next/link';
import { useState, type ReactNode } from 'react';

import type { TestAnswerResponse } from '@dakly/contracts/ai-practice';
import { cn } from '@dakly/ui/cn';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@dakly/ui/dropdown-menu';

import { agentHref } from '../agent-tabs';
import { useAskTestQuestion } from '../api/test-agent';
import { handoverExplanations } from '../handover-reasons';
import { formatTime } from '@/lib/format-date';

type Message = { from: 'customer' | 'agent'; text: string; at: string };

export type AgentChat = ReturnType<typeof useAgentChat>;

export function useAgentChat() {
  const [messages, setMessages] = useState<Message[]>([]);
  const [last, setLast] = useState<{ question: string; answer: TestAnswerResponse } | null>(null);
  const ask = useAskTestQuestion();
  const add = (from: Message['from'], text: string) =>
    setMessages((all) => [...all, { from, text, at: new Date().toISOString() }]);
  const send = (question: string) => {
    add('customer', question);
    ask.mutate(
      { question },
      {
        onSuccess: (answer) => {
          setLast({ question, answer });
          add(
            'agent',
            answer.kind === 'reply'
              ? answer.text
              : `(Dakly stops and calls your team: ${handoverExplanations[answer.reason]})`,
          );
        },
        onError: (error) => add('agent', error.message),
      },
    );
  };
  const reset = () => {
    setMessages([]);
    setLast(null);
  };
  return { messages, last, send, reset, pending: ask.isPending };
}

// Practice chat: nothing is sent to a customer and nothing is saved.
export function AgentChatWidget({ chat, className }: { chat: AgentChat; className?: string }) {
  const { messages, send, pending } = chat;
  return (
    <section
      aria-label="Practice chat"
      className={cn('rounded-xl flex min-h-96 flex-col bg-surface p-4 shadow-card', className)}
    >
      <ChatHeader onReset={chat.reset} />
      <ul aria-live="polite" className="mt-4 flex flex-1 flex-col gap-4">
        <Bubble from="agent">Hello, how can I help you?</Bubble>
        {messages.map((message, index) => (
          <Bubble key={index} from={message.from} at={message.at}>
            {message.text}
          </Bubble>
        ))}
        {pending ? (
          <li role="status" className="text-sm text-text-muted">
            Dakly is working on a reply…
          </li>
        ) : null}
      </ul>
      <ChatInput pending={pending} onSend={send} />
      <div className="mt-2 flex items-center justify-between text-text-muted">
        <span className="flex items-center gap-2">
          <ComposerTool label="Attach a file">
            <Paperclip aria-hidden="true" size={18} strokeWidth={1.75} />
          </ComposerTool>
          <ComposerTool label="Add an emoji">
            <Smile aria-hidden="true" size={18} strokeWidth={1.75} />
          </ComposerTool>
        </span>
        <p className="text-xs uppercase">
          Powered by <span className="text-base normal-case">Dakly</span>
        </p>
      </div>
    </section>
  );
}

function ChatHeader({ onReset }: { onReset: () => void }) {
  return (
    <header className="flex items-center gap-3">
      <Link
        href={agentHref({ tab: 'knowledge' })}
        aria-label="Close the practice chat"
        className="flex size-8 items-center justify-center text-text-muted hover:text-text"
      >
        <ChevronLeft aria-hidden="true" size={20} strokeWidth={1.75} />
      </Link>
      <span className="flex size-8 items-center justify-center rounded-full bg-surface-muted text-text-muted">
        <UserRound aria-hidden="true" size={16} strokeWidth={1.75} />
      </span>
      <h3 className="flex-1 font-medium">Hi there</h3>
      <DropdownMenu>
        <DropdownMenuTrigger
          aria-label="Chat options"
          className="flex size-8 items-center justify-center text-text-muted hover:text-text"
        >
          <EllipsisVertical aria-hidden="true" size={18} strokeWidth={1.75} />
        </DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuItem onSelect={onReset}>Reset chat</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </header>
  );
}

// The practice chat has no files or emoji yet, so the design's two tools are shown inactive.
function ComposerTool({ label, children }: { label: string; children: ReactNode }) {
  return (
    <button
      type="button"
      disabled
      aria-label={label}
      className="flex size-8 items-center justify-center focus-visible:outline-2 focus-visible:outline-focus max-md:size-11"
    >
      {children}
    </button>
  );
}

function ChatInput({ pending, onSend }: { pending: boolean; onSend: (text: string) => void }) {
  const [draft, setDraft] = useState('');
  return (
    <form
      className="mt-4 flex items-center gap-2 border-t border-border pt-3"
      onSubmit={(event) => {
        event.preventDefault();
        const question = draft.trim();
        if (!question || pending) return;
        setDraft('');
        onSend(question);
      }}
    >
      <input
        aria-label="Customer message"
        placeholder="Enter your message..."
        className="min-w-0 flex-1 bg-transparent py-2 text-base placeholder:text-text-muted focus-visible:outline-2 focus-visible:outline-focus"
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
      />
      <button
        type="submit"
        aria-label="Send"
        disabled={!draft.trim() || pending}
        className="flex size-8 items-center justify-center text-action focus-visible:outline-2 focus-visible:outline-focus disabled:text-text-subtle max-md:size-11"
      >
        <Send aria-hidden="true" size={18} strokeWidth={1.75} />
      </button>
    </form>
  );
}

function Bubble({ from, at, children }: { from: Message['from']; at?: string; children: string }) {
  const customer = from === 'customer';
  return (
    <li className={cn('flex flex-col gap-1', customer ? 'items-end' : 'items-start')}>
      <p
        className={cn(
          'rounded-xl max-w-[85%] px-4 py-3 whitespace-pre-wrap',
          customer ? 'bg-action text-on-primary' : 'bg-surface-muted text-text',
        )}
      >
        {children}
      </p>
      {at && !customer ? (
        <span className="text-xs text-text-muted">Dakly AI Agent - Today, {formatTime(at)}</span>
      ) : null}
    </li>
  );
}
