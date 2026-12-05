import { Sparkles } from 'lucide-react';
import { useFormContext } from 'react-hook-form';
import { z } from 'zod';

import { knowledgeAnswerMaxLength } from '@dakly/contracts/knowledge';
import { Button } from '@dakly/ui/button';
import { FormField } from '@dakly/ui/form-field';
import { Input } from '@dakly/ui/input';
import { Textarea } from '@dakly/ui/textarea';
import { useToast } from '@dakly/ui/toast';

import { usePolishKnowledgeAnswer } from '../api/knowledge-items';

// The server accepts an answer without a question; the form asks for both, and holds the
// keywords as one comma separated line.
export const answerSchema = z.strictObject({
  // A short label for the list; the Knowledge page asks for it, the quick dialogs do not.
  title: z.string().trim().max(120, 'Keep the title under 120 characters.').optional(),
  question: z.string().trim().min(1, 'Write what customers ask.').max(500),
  answer: z
    .string()
    .trim()
    .min(1, 'Write how Dakly should answer.')
    .max(knowledgeAnswerMaxLength)
    .refine((text) => !text.includes('\u0000'), 'Remove the null character'),
  keywords: z.string(),
});

export type AnswerFormValues = z.infer<typeof answerSchema>;

export function splitKeywords(line: string): string[] {
  const words = line
    .split(/[,،]/)
    .map((word) => word.trim())
    .filter(Boolean);
  return [...new Set(words)];
}

// The quick dialog from the test chat is shorter than the Knowledge page form: one line for the
// words and a smaller reply box.
export function AnswerFields({ compact = false }: { compact?: boolean }) {
  const { register } = useFormContext<AnswerFormValues>();
  return (
    <>
      <FormField name="question" label="When a customer asks">
        {(control) => (
          <Input
            {...control}
            autoFocus
            placeholder="e.g. Showroom kothay?"
            {...register('question')}
          />
        )}
      </FormField>
      <FormField
        name="answer"
        label={compact ? 'Dakly replies' : 'Add replies'}
        action={<PolishButton />}
      >
        {(control) => (
          <Textarea
            {...control}
            rows={compact ? 4 : 8}
            placeholder="Write the answer in your own words"
            {...register('answer')}
          />
        )}
      </FormField>
      <FormField
        name="keywords"
        label="Also use it for these words"
        hint="Optional · separate with commas. Dakly picks words from the question if you leave this empty."
      >
        {(control) =>
          compact ? (
            <Input
              {...control}
              placeholder="e.g. showroom, dokan kothay, শোরুম"
              {...register('keywords')}
            />
          ) : (
            <Textarea
              {...control}
              rows={3}
              placeholder="e.g. Showroom, dokan kothay, dokan er location, শোরুম, দোকান কোথায়"
              {...register('keywords')}
            />
          )
        }
      </FormField>
    </>
  );
}

// Puts the polished reply in the box for the owner to read; nothing is saved yet.
function PolishButton() {
  const { getValues, setValue, watch } = useFormContext<AnswerFormValues>();
  const polish = usePolishKnowledgeAnswer();
  const toast = useToast();
  const polishAnswer = () =>
    polish.mutate(
      { question: getValues('question').trim(), answer: getValues('answer').trim() },
      {
        onSuccess: ({ answer }) => {
          setValue('answer', answer, { shouldDirty: true });
          toast('Dakly polished the answer.');
        },
        onError: (error) => toast(error.message),
      },
    );
  return (
    <Button
      variant="secondary"
      className="min-h-8 px-3 py-1 text-sm"
      loading={polish.isPending}
      disabled={!watch('answer').trim()}
      onClick={polishAnswer}
    >
      <Sparkles aria-hidden="true" size={16} strokeWidth={1.75} />
      Polish with AI
    </Button>
  );
}
