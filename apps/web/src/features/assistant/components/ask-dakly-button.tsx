'use client';
import { Sparkles } from 'lucide-react';
import dynamic from 'next/dynamic';
import { useState } from 'react';

import { Button } from '@dakly/ui/button';

import { useAskPanel } from '../hooks/use-ask-panel';
import type { Turn } from './ask-dakly-panel';
import { useSessionContext } from '@/lib/session-context';

// The panel is large and only opens on a tap.
const AskDaklyPanel = dynamic(() => import('./ask-dakly-panel').then((m) => m.AskDaklyPanel));

export function AskDaklyButton() {
  const { data } = useSessionContext();
  return data?.currentStore ? (
    <StoreAskDaklyButton key={`${data.currentStore.storeId}:${data.contextTag}`} />
  ) : null;
}

function StoreAskDaklyButton() {
  const [isOpen, setOpen] = useAskPanel();
  // Kept here, so closing the panel does not lose the conversation.
  const [turns, setTurns] = useState<Turn[]>([]);
  const [threadId, setThreadId] = useState<string>();
  return (
    <>
      <Button
        className="shrink-0 bg-inverse px-3 text-on-primary hover:bg-inverse/85"
        aria-expanded={isOpen}
        onClick={() => setOpen(true)}
      >
        <Sparkles aria-hidden="true" size={16} />
        <span className="max-sm:sr-only">Ask Dakly AI</span>
      </Button>
      {isOpen ? (
        <AskDaklyPanel
          turns={turns}
          onTurns={setTurns}
          onClose={() => setOpen(false)}
          threadId={threadId}
          onThreadId={setThreadId}
        />
      ) : null}
    </>
  );
}
