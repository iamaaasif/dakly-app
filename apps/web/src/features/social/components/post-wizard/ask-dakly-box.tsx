import { RefreshCw, Send, Sparkles } from 'lucide-react';
import { useState } from 'react';

import { Button } from '@dakly/ui/button';

type AskDaklyBoxProps = {
  label: string;
  placeholder: string;
  pending: boolean;
  error: string | null;
  canAsk: boolean;
  canRegenerate: boolean;
  regenerateNote?: string;
  onRegenerate: () => void;
  onChange: (instruction: string, then: () => void) => void;
};

// The "Ask Dakly AI to change it" box shared by the wizard steps that AI writes or draws for.
export function AskDaklyBox(props: AskDaklyBoxProps) {
  const { label, placeholder, pending, error, canAsk, onChange } = props;
  const [instruction, setInstruction] = useState('');
  const trimmed = instruction.trim();
  return (
    <section
      aria-labelledby="ask-dakly"
      className="rounded-2xl shadow-sm overflow-hidden border border-primary bg-surface"
    >
      <AskHeader {...props} />
      <form
        className="flex items-center gap-3 p-3"
        onSubmit={(event) => {
          event.preventDefault();
          if (trimmed && canAsk) onChange(trimmed, () => setInstruction(''));
        }}
      >
        <Sparkles aria-hidden="true" size={14} strokeWidth={1.75} className="text-action" />
        <input
          aria-label={label}
          value={instruction}
          maxLength={300}
          onChange={(event) => setInstruction(event.target.value)}
          placeholder={placeholder}
          className="min-h-10 min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-text-muted"
        />
        <button
          type="submit"
          aria-label="Send the change"
          disabled={pending || !trimmed || !canAsk}
          className="grid size-10 shrink-0 place-items-center rounded-lg bg-primary text-on-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus disabled:opacity-40"
        >
          <Send aria-hidden="true" size={16} strokeWidth={1.75} />
        </button>
      </form>
      {error && (
        <p role="alert" className="px-4 pb-3 text-sm text-danger">
          {error}
        </p>
      )}
    </section>
  );
}

function AskHeader(props: AskDaklyBoxProps) {
  const { pending, canRegenerate, regenerateNote, onRegenerate } = props;
  return (
    <header className="flex flex-wrap items-center gap-3 border-b border-border px-4 py-3">
      <span aria-hidden="true" className="size-7 shrink-0 rounded-lg bg-primary" />
      <div className="min-w-40 flex-1">
        <h2 id="ask-dakly" className="text-sm font-semibold">
          Ask Dakly AI to change it
        </h2>
        <p className="text-xs text-text-muted">Tell it what to change, in any language</p>
      </div>
      <Button
        variant="secondary"
        size="sm"
        loading={pending}
        disabled={!canRegenerate}
        onClick={onRegenerate}
      >
        <RefreshCw aria-hidden="true" size={14} strokeWidth={1.75} />
        Regenerate
        {regenerateNote && <span className="text-text-muted">{regenerateNote}</span>}
      </Button>
    </header>
  );
}
