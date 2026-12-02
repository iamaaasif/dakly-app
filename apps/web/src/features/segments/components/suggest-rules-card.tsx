'use client';
import { Sparkles } from 'lucide-react';
import { useState, type KeyboardEvent } from 'react';
import { useFormContext } from 'react-hook-form';

import {
  type CreateSegmentInput,
  MAX_SEGMENT_SENTENCE_LENGTH,
  suggestSegmentRulesSchema,
} from '@dakly/contracts/segments';
import { Button } from '@dakly/ui/button';
import { Card } from '@dakly/ui/card';
import { Input } from '@dakly/ui/input';

import { useSuggestSegmentRules } from '../api/suggest-segment-rules';
import { groupLooseConditions } from '../segment-labels';

// "Ask Dakly AI to write the rules": the answer fills the builder below; the owner still
// reviews the rules and the count before saving.
export function SuggestRulesCard() {
  const form = useFormContext<CreateSegmentInput>();
  const suggest = useSuggestSegmentRules();
  const [sentence, setSentence] = useState('');
  const [note, setNote] = useState<string | null>(null);
  const valid = suggestSegmentRulesSchema.safeParse({ sentence }).success;

  function generate() {
    if (!valid || suggest.isPending) return;
    setNote(null);
    suggest.mutate(sentence, {
      onSuccess: ({ rules, unusedParts }) => {
        // Not reset(): the owner still has to save what Dakly AI wrote, so the form stays dirty.
        if (rules) form.setValue('rules', groupLooseConditions(rules), { shouldDirty: true });
        setNote(describe(rules !== null, unusedParts));
      },
    });
  }
  // Enter generates; it must not save the segment.
  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    generate();
  }

  return (
    <Card className="space-y-3 p-4 sm:p-5">
      <h2 className="flex items-center gap-2 text-sm font-semibold">
        <Sparkles aria-hidden="true" size={14} className="text-primary" />
        Ask Dakly AI to write the rules
      </h2>
      <div className="flex flex-col gap-2 sm:flex-row">
        <Input
          aria-label="Describe the customers in your own words"
          placeholder="Describe the customers in your own words"
          value={sentence}
          maxLength={MAX_SEGMENT_SENTENCE_LENGTH}
          onChange={(event) => setSentence(event.target.value)}
          onKeyDown={onKeyDown}
        />
        <Button
          type="button"
          variant="secondary"
          className="shrink-0 border-action whitespace-nowrap text-action"
          disabled={!valid}
          loading={suggest.isPending}
          onClick={generate}
        >
          {suggest.isPending ? 'Writing rules...' : 'Generate rules'}
        </Button>
      </div>
      {suggest.error ? (
        <p role="alert" className="text-sm text-danger">
          {suggest.error.message}
        </p>
      ) : null}
      {note ? (
        <p role="status" className="text-sm text-text-secondary">
          {note}
        </p>
      ) : null}
    </Card>
  );
}

function describe(usedAny: boolean, unusedParts: string[]): string {
  const missed = unusedParts.length
    ? ` Not used: ${unusedParts.join(', ')}. Add those by hand.`
    : '';
  return usedAny
    ? `Rules written. Check them below before you save.${missed}`
    : `No part of that could be turned into a rule.${missed}`;
}
