import Link from 'next/link';
import { useState } from 'react';

import type { TestAnswerResponse, TestAnswerSource } from '@dakly/contracts/ai-practice';
import type { KnowledgeItemResponse } from '@dakly/contracts/knowledge';
import { Button } from '@dakly/ui/button';

import { agentHref } from '../agent-tabs';
import { useKnowledgeItems } from '../api/knowledge-items';
import { type handoverExplanations } from '../handover-reasons';
import { AgentChatWidget, useAgentChat } from './agent-chat-widget';
import { KnowledgeAnswerForm } from './knowledge-answer-form';

const examples = ['Where is your showroom?', 'Is the fabric real cotton?', 'Kurti te pocket ache?'];

const unknownLine = 'Dakly doesn’t know this yet, so it calls your team.';

function sourceLine(source: TestAnswerSource): string {
  if (source.kind === 'answer')
    return source.question
      ? `Answered from your answer: “${source.question}”`
      : 'Answered from your answer';
  if (source.kind === 'file')
    return source.fileName ? `Answered from ${source.fileName}` : 'Answered from a file';
  if (source.kind === 'website')
    return source.url
      ? `Answered from your website link: ${source.url}`
      : 'Answered from your website';
  if (source.kind === 'products') return 'Answered from Products and stock';
  if (source.kind === 'store_rules') return 'Answered from Store rules';
  return 'General reply';
}

// What the design shows under a hand-over: the missing answer in red, a rule in green, and
// nothing when the AI itself was not available.
function handoverLine(reason: keyof typeof handoverExplanations) {
  if (reason === 'out_of_scope') return { text: unknownLine, isProblem: true };
  if (reason === 'ai_unavailable' || reason === 'allowance_used') return null;
  return { text: 'Hand-off rule', isProblem: false };
}

// The answer Dakly used, when it came from one the owner wrote and the list has it.
function usedAnswer(answer: TestAnswerResponse, items: KnowledgeItemResponse[] | undefined) {
  if (answer.kind !== 'reply' || answer.source.kind !== 'answer') return undefined;
  const { itemId } = answer.source;
  return items?.find((item) => item.id === itemId);
}

// An edit starts from the answer used; a new answer starts from the message and Dakly's reply.
function formStart(
  used: KnowledgeItemResponse | undefined,
  question: string,
  answer: TestAnswerResponse,
) {
  if (used)
    return {
      id: used.id,
      question: used.question ?? question,
      answer: used.answer ?? '',
      keywords: used.keywords,
    };
  return { id: null, question, answer: answer.kind === 'reply' ? answer.text : '', keywords: [] };
}

// Not right? The owner changes the answer Dakly used, or teaches a new one when it had none.
function FixAnswer({ question, answer }: { question: string; answer: TestAnswerResponse }) {
  const [open, setOpen] = useState(false);
  const items = useKnowledgeItems();
  const used = usedAnswer(answer, items.data?.items);
  // The design teaches only when Knowledge had nothing; every other result can be changed.
  const teaches = answer.kind === 'handover' && answer.reason === 'out_of_scope';
  return (
    <>
      <Button variant="secondary" onClick={() => setOpen(true)}>
        {teaches ? 'Teach Dakly the answer' : 'Not right? Change the answer'}
      </Button>
      {open ? (
        <KnowledgeAnswerForm {...formStart(used, question, answer)} onDone={() => setOpen(false)} />
      ) : null}
    </>
  );
}

// Where the last answer came from, and the way to fix it, beside the chat.
function LastResult({ question, answer }: { question: string; answer: TestAnswerResponse }) {
  const line =
    answer.kind === 'reply'
      ? { text: sourceLine(answer.source), isProblem: false }
      : handoverLine(answer.reason);
  return (
    <section aria-label="Test result" className="flex flex-col items-end gap-2">
      {line ? (
        <p
          className={`text-right text-sm font-semibold ${line.isProblem ? 'text-danger' : 'text-success'}`}
        >
          {line.text}
        </p>
      ) : null}
      <FixAnswer question={question} answer={answer} />
    </section>
  );
}

export function TestAgentTab({ canEdit }: { canEdit: boolean }) {
  const chat = useAgentChat();
  if (!canEdit)
    return <p className="text-text-muted">Only owners and admins can test the agent.</p>;
  return (
    <div className="grid gap-6 rounded-lg bg-surface p-4 md:p-6 lg:grid-cols-[minmax(0,26rem)_minmax(0,1fr)]">
      <AgentChatWidget chat={chat} />
      <div className="flex flex-col gap-4">
        <div className="flex items-start justify-between gap-3">
          <h2 className="text-lg font-semibold">Test Dakly AI with your knowledge</h2>
          <Button variant="link" size="sm" onClick={chat.reset}>
            Reset test
          </Button>
        </div>
        <p className="text-text-muted">
          Type a question or try one of these examples to see how Dakly responds. Test questions do
          not count toward your AI conversations.
        </p>
        <div className="flex flex-col items-start gap-3">
          {examples.map((example) => (
            <Button
              key={example}
              variant="secondary"
              className="min-h-8 rounded-full border-0 bg-primary-soft px-3 py-1 text-sm hover:bg-primary-soft"
              disabled={chat.pending}
              onClick={() => chat.send(example)}
            >
              {example}
            </Button>
          ))}
        </div>
        {chat.last ? <LastResult question={chat.last.question} answer={chat.last.answer} /> : null}
        <p className="mt-auto rounded-md bg-surface-muted p-3">
          To enhance Dakly’s response quality and efficiency, keep adding more knowledge.{' '}
          <Link href={agentHref({ tab: 'knowledge' })} className="block text-action">
            Add more knowledge
          </Link>
        </p>
      </div>
    </div>
  );
}
