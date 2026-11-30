import {
  discountPercents,
  discountPostTypes,
  postDescriptionMaxLength,
  postLanguages,
  postTypes,
} from '@dakly/contracts/social';
import { cn } from '@dakly/ui/cn';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@dakly/ui/select';
import { Textarea } from '@dakly/ui/textarea';

import { useProductChoices } from '../../api/get-product-choices';
import { postLanguageLabels, postTypeLabels } from '../../social-labels';
import { useBrief } from './use-brief';

const noProduct = 'none';

export function TypeStep() {
  return (
    <div className="rounded-2xl space-y-8 border border-border bg-surface p-5 md:p-6">
      <Question number={1} title="Post type">
        <PostTypeField />
      </Question>
      <Question number={2} title="Product" hint="Optional">
        <ProductField />
      </Question>
      <Question number={3} title="Write it in">
        <LanguageField />
      </Question>
      <DescriptionQuestion />
    </div>
  );
}

function PostTypeField() {
  const { brief, change } = useBrief();
  const asksDiscount = discountPostTypes.some((type) => type === brief.postType);
  return (
    <>
      <Select
        value={brief.postType}
        onValueChange={(value) => {
          const postType = postTypes.find((type) => type === value);
          if (!postType) return;
          // A type with no offer must carry no discount; a sale type gets the first chip back.
          const offers = discountPostTypes.some((type) => type === postType);
          change({ postType, discountPercent: offers ? (brief.discountPercent ?? 15) : null });
        }}
      >
        <SelectTrigger aria-label="Post type" className="min-h-12">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {postTypes.map((type) => (
            <SelectItem key={type} value={type}>
              {postTypeLabels[type]}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {asksDiscount && (
        <div role="group" aria-label="How much off?" className="flex flex-wrap items-center gap-2">
          <span className="mr-1 text-sm text-text-secondary">How much off?</span>
          {discountPercents.map((percent) => (
            <button
              key={percent}
              type="button"
              aria-pressed={brief.discountPercent === percent}
              onClick={() => change({ discountPercent: percent })}
              className={cn(
                'min-h-10 min-w-12 rounded-md border px-3 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus',
                brief.discountPercent === percent
                  ? 'border-inverse bg-inverse text-on-primary'
                  : 'border-input-border bg-surface text-text hover:bg-surface-muted',
              )}
            >
              {percent}%
            </button>
          ))}
        </div>
      )}
    </>
  );
}

function ProductField() {
  const { brief, change } = useBrief();
  const products = useProductChoices();
  return (
    <Select
      value={brief.productId ?? noProduct}
      onValueChange={(value) => change({ productId: value === noProduct ? null : value })}
    >
      <SelectTrigger aria-label="Product" className="min-h-12">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={noProduct}>No Product - General Post</SelectItem>
        {(products.data ?? []).map(({ id, name }) => (
          <SelectItem key={id} value={id}>
            {name}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

function LanguageField() {
  const { brief, change } = useBrief();
  return (
    <div
      role="radiogroup"
      aria-label="Write it in"
      className="inline-flex rounded-lg bg-surface-muted p-1"
    >
      {postLanguages.map((language) => (
        <button
          key={language}
          type="button"
          role="radio"
          aria-checked={brief.language === language}
          onClick={() => change({ language })}
          className={cn(
            'min-h-10 rounded-md px-4 text-sm focus-visible:outline-2 focus-visible:outline-focus',
            brief.language === language
              ? 'shadow-sm bg-surface font-semibold'
              : 'text-text-secondary',
          )}
        >
          {postLanguageLabels[language]}
        </button>
      ))}
    </div>
  );
}

function DescriptionQuestion() {
  const { brief, change } = useBrief();
  return (
    <Question
      number={4}
      title="Short description"
      aside={`${brief.description.length} / ${postDescriptionMaxLength}`}
    >
      <Textarea
        aria-label="Short description"
        value={brief.description}
        maxLength={postDescriptionMaxLength}
        placeholder="e.g. Cotton panjabi and kurti, all sizes, offer ends Friday"
        className="min-h-28"
        onChange={(event) => change({ description: event.target.value })}
      />
      <p className="text-sm text-text-muted">
        Say what you sell and anything special. Dakly AI does the rest.
      </p>
    </Question>
  );
}

type QuestionProps = {
  number: number;
  title: string;
  hint?: string;
  aside?: string;
  children: React.ReactNode;
};

function Question({ number, title, hint, aside, children }: QuestionProps) {
  return (
    <section className="space-y-3">
      <h2 className="flex items-center gap-2 text-sm font-semibold">
        <span
          aria-hidden="true"
          className="grid size-6 place-items-center rounded-full bg-surface-muted text-xs text-text-secondary"
        >
          {number}
        </span>
        {title}
        {hint && <span className="text-xs font-normal text-text-muted">{hint}</span>}
        {aside && (
          <span className="ml-auto text-xs font-normal text-text-muted tabular-nums">{aside}</span>
        )}
      </h2>
      {children}
    </section>
  );
}
