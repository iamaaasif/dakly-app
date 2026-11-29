import { Send, UserRound } from 'lucide-react';
import { useState } from 'react';

import type { TestAnswerResponse } from '@dakly/contracts/ai-practice';
import { cn } from '@dakly/ui/cn';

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
              : `Dakly stops and calls your team. ${handoverExplanations[answer.reason]}`,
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
      <header className="flex items-center gap-2">
        <span className="flex size-6 items-center justify-center rounded-full bg-surface-muted text-text-muted">
          <UserRound aria-hidden="true" size={14} strokeWidth={1.75} />
        </span>
        <h3 className="font-medium">Hi there</h3>
      </header>
      <ul aria-live="polite" className="mt-4 flex flex-1 flex-col gap-3">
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
      <p className="mt-2 text-right text-xs text-text-muted uppercase">
        Powered by <span className="text-base normal-case">Dakly</span>
      </p>
    </section>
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
        className="flex size-8 items-center justify-center text-action disabled:text-text-subtle"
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
