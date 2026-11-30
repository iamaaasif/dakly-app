import { X } from 'lucide-react';
import { useId, useState } from 'react';

import { Button } from '@dakly/ui/button';
import { Input } from '@dakly/ui/input';
import { Label } from '@dakly/ui/label';
import { MultiSelect } from '@dakly/ui/multi-select';

import { colourSwatches } from '../colour-swatches';
import { optionNameKey, valueSuggestions, type GridOption } from '../product-variant-grid';

// One call adds every piece of a pasted list, so no piece overwrites another.
function matchAdded(values: string[], added: string[]) {
  const known = new Map(values.map((value) => [value.toLowerCase(), value]));
  const chosen: string[] = [];
  const created: string[] = [];
  for (const value of added) {
    const existing = known.get(value.toLowerCase());
    if (!existing) {
      known.set(value.toLowerCase(), value);
      created.push(value);
    }
    chosen.push(existing ?? value);
  }
  return { chosen, created };
}

type OptionDraftProps = {
  option: GridOption;
  onApply: (draft: GridOption) => string | null;
  onCancel: () => void;
  onDelete?: () => void;
};

export function OptionDraft({ option, onApply, onCancel, onDelete }: OptionDraftProps) {
  const [draft, setDraft] = useState(option);
  const [custom, setCustom] = useState(option.values);
  const [error, setError] = useState<string | null>(null);
  const title = draft.name.trim() || 'option';
  const savedValues = [...custom, ...draft.values];
  const known = new Map(savedValues.map((value) => [value.toLowerCase(), value]));
  const presets = valueSuggestions(title).map((value) => known.get(value.toLowerCase()) ?? value);
  const values = [...new Set([...presets, ...savedValues])];
  const addNew = (added: string[]) => {
    const { chosen, created } = matchAdded(values, added);
    setCustom([...custom, ...created]);
    setDraft({ ...draft, values: [...new Set([...draft.values, ...chosen])] });
  };
  return (
    <div className="space-y-3 rounded-md border border-variation-border p-3">
      <OptionDraftName
        name={draft.name}
        onChange={(name) => setDraft({ ...draft, name })}
        onApply={() => setError(onApply(draft))}
      />
      <MultiSelect
        label={`Add values to ${title}`}
        triggerLabel={`Add item to ${title}`}
        items={values.map((value) => ({
          value,
          decoration: <ColourSwatch option={title} value={value} />,
        }))}
        selected={draft.values}
        onChange={(next) => setDraft({ ...draft, values: next })}
        onAddValue={(value) =>
          addNew(
            value
              .split(',')
              .map((piece) => piece.trim())
              .filter(Boolean),
          )
        }
      >
        <OptionChips
          option={draft}
          onRemove={(value) =>
            setDraft({ ...draft, values: draft.values.filter((current) => current !== value) })
          }
        />
      </MultiSelect>
      {error ? (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      ) : null}
      <OptionDraftActions
        onCancel={onCancel}
        onDelete={onDelete}
        onApply={() => setError(onApply(draft))}
      />
    </div>
  );
}

type OptionDraftActionsProps = Pick<OptionDraftProps, 'onCancel' | 'onDelete'> & {
  onApply: () => void;
};

function OptionDraftActions({ onCancel, onDelete, onApply }: OptionDraftActionsProps) {
  return (
    <div className="flex flex-wrap justify-end gap-2">
      {onDelete ? (
        <Button variant="link" className="mr-auto px-1 text-danger" onClick={onDelete}>
          Delete
        </Button>
      ) : null}
      <Button
        variant="secondary"
        className="border-transparent bg-variation-control hover:bg-variation-border"
        aria-label="Cancel option changes"
        onClick={onCancel}
      >
        Cancel
      </Button>
      <Button onClick={onApply}>Apply</Button>
    </div>
  );
}

export function OptionChips({
  option,
  onRemove,
}: {
  option: GridOption;
  onRemove?: (value: string) => void;
}) {
  if (!option.values.length) return null;
  return (
    <div className="contents">
      {option.values.map((value) => (
        <span
          key={value}
          className="inline-flex min-h-7 max-w-full items-center gap-1 rounded-sm bg-variation-control px-2 text-sm"
        >
          <ColourSwatch option={option.name} value={value} />
          <span className="wrap-anywhere">{value}</span>
          {onRemove ? (
            <Button
              aria-label={`Remove ${value} from ${option.name.trim() || 'option'}`}
              variant="link"
              className="min-h-8 min-w-8 px-0 text-text hover:bg-variation-border hover:no-underline"
              onClick={() => onRemove(value)}
            >
              <X size={14} aria-hidden="true" />
            </Button>
          ) : null}
        </span>
      ))}
    </div>
  );
}

function ColourSwatch({ option, value }: { option: string; value: string }) {
  if (optionNameKey(option) !== 'color') return null;
  const backgroundColor = colourSwatches.get(value.trim().toLowerCase());
  return backgroundColor ? (
    <span
      aria-hidden="true"
      style={{ backgroundColor }}
      className="size-4 shrink-0 rounded-sm border border-border"
    />
  ) : null;
}

type OptionDraftNameProps = { name: string; onChange: (name: string) => void; onApply: () => void };

function OptionDraftName({ name, onChange, onApply }: OptionDraftNameProps) {
  const id = useId();
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id} className="sr-only">
        Option name
      </Label>
      <Input
        id={id}
        autoFocus
        placeholder="Option name, for example Color"
        value={name}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;
          event.preventDefault();
          onApply();
        }}
      />
    </div>
  );
}
