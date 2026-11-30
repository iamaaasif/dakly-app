import { PencilLine, RefreshCw, Send, Sparkles } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useFormContext } from 'react-hook-form';

import type { ContentWriteInput } from '@dakly/contracts/content-writing';
import type { CreatePostInput, PostBrief } from '@dakly/contracts/social';
import { Button } from '@dakly/ui/button';

import { useWriteCaption } from '../../api/write-caption';
import { postTypeLabels } from '../../social-labels';
import { useBrief } from './use-brief';

const writingLanguages = { bangla: 'bn', english: 'en', banglish: 'banglish' } as const;

function writingBase(brief: PostBrief) {
  return {
    kind: 'facebook_post',
    tone: 'friendly',
    language: writingLanguages[brief.language],
    ...(brief.productId ? { productId: brief.productId } : {}),
    ...(brief.discountPercent ? { discountPercent: brief.discountPercent } : {}),
  } as const;
}

function topicOf(brief: PostBrief) {
  const type = postTypeLabels[brief.postType];
  return brief.description ? `${type}: ${brief.description}` : type;
}

function useContentWriting() {
  const { watch, setValue } = useFormContext<CreatePostInput>();
  const { brief } = useBrief();
  const caption = watch('caption') ?? '';
  const write = useWriteCaption();
  const started = useRef(false);
  const run = (input: ContentWriteInput, then?: () => void) =>
    write.mutate(input, {
      onSuccess: ({ options: [text] }) => {
        if (!text) return;
        setValue('caption', text, { shouldDirty: true });
        setValue('isAiWritten', true);
        then?.();
      },
    });
  const generate = () =>
    run({ ...writingBase(brief), operation: 'generate', single: true, topic: topicOf(brief) });
  const change = (instruction: string, then: () => void) =>
    run({ ...writingBase(brief), operation: 'revise', body: caption, instruction }, then);

  // Write the first draft once, when the owner arrives with nothing yet.
  useEffect(() => {
    if (started.current || caption) return;
    started.current = true;
    generate();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only on arrival
  }, []);
  return { caption, write, generate, change };
}

// Step 2: the post text is written from step 1, then the owner types over it or asks Dakly AI to change it.
export function ContentStep() {
  const { setValue } = useFormContext<CreatePostInput>();
  const { caption, write, generate, change } = useContentWriting();
  return (
    <div className="space-y-6">
      <section
        aria-labelledby="your-post"
        className="rounded-2xl overflow-hidden border border-border bg-surface"
      >
        <header className="flex items-center justify-between gap-3 border-b border-border px-4 py-3">
          <h2 id="your-post" className="flex items-center gap-2 text-sm font-semibold">
            <Sparkles aria-hidden="true" size={14} strokeWidth={1.75} className="text-action" />
            Your post
          </h2>
          <span className="text-xs text-text-muted">{caption.length} characters</span>
        </header>
        <div className="p-4">
          <textarea
            aria-label="Post text"
            value={caption}
            onChange={(event) => setValue('caption', event.target.value, { shouldDirty: true })}
            disabled={write.isPending && !caption}
            placeholder={write.isPending ? 'Dakly AI is writing your post…' : 'Write your post'}
            className="field-sizing-content min-h-48 w-full resize-none bg-transparent text-sm leading-6 outline-none placeholder:text-text-muted focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-focus"
          />
        </div>
        <p className="flex items-center gap-2 px-4 pb-3 text-xs text-text-muted">
          <PencilLine aria-hidden="true" size={14} strokeWidth={1.75} />
          Tap the text to change any word
        </p>
      </section>
      <AskDakly
        pending={write.isPending}
        error={write.isError ? write.error.message : null}
        hasText={Boolean(caption.trim())}
        onRegenerate={generate}
        onChange={change}
      />
    </div>
  );
}

type AskDaklyProps = {
  pending: boolean;
  error: string | null;
  hasText: boolean;
  onRegenerate: () => void;
  onChange: (instruction: string, then: () => void) => void;
};

function AskDakly({ pending, error, hasText, onRegenerate, onChange }: AskDaklyProps) {
  const [instruction, setInstruction] = useState('');
  const trimmed = instruction.trim();
  return (
    <section
      aria-labelledby="ask-dakly"
      className="rounded-2xl shadow-sm overflow-hidden border border-primary bg-surface"
    >
      <header className="flex items-center gap-3 border-b border-border px-4 py-3">
        <span aria-hidden="true" className="size-7 shrink-0 rounded-lg bg-primary" />
        <div className="min-w-0 flex-1">
          <h2 id="ask-dakly" className="text-sm font-semibold">
            Ask Dakly AI to change it
          </h2>
          <p className="text-xs text-text-muted">Tell it what to change, in any language</p>
        </div>
        <Button variant="secondary" size="sm" loading={pending} onClick={onRegenerate}>
          <RefreshCw aria-hidden="true" size={14} strokeWidth={1.75} />
          Regenerate
        </Button>
      </header>
      <form
        className="flex items-center gap-3 p-3"
        onSubmit={(event) => {
          event.preventDefault();
          if (trimmed && hasText) onChange(trimmed, () => setInstruction(''));
        }}
      >
        <Sparkles aria-hidden="true" size={14} strokeWidth={1.75} className="text-action" />
        <input
          aria-label="What should Dakly AI change?"
          value={instruction}
          maxLength={500}
          onChange={(event) => setInstruction(event.target.value)}
          placeholder="e.g. Make it shorter, write in English, add the price ৳1,850"
          className="min-h-10 min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-text-muted"
        />
        <button
          type="submit"
          aria-label="Change the post"
          disabled={pending || !trimmed || !hasText}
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
