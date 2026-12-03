import { GripVertical } from 'lucide-react';

import { cn } from '@dakly/ui/cn';

import type { NewStepKind } from '../workflow-graph-edit';
import { dragType, stepChoices } from './workflow-step-choices';
import { smsAvailable } from '@/lib/messaging-channels';

type Props = {
  disabled: boolean;
  canAddKind: (kind: NewStepKind) => boolean;
  onAdd: (kind: NewStepKind) => void;
};

export function WorkflowPalette({ disabled, canAddKind, onAdd }: Props) {
  const groups = ['Messages', 'Comment replies', 'Flow actions'] as const;
  return (
    <aside
      aria-label="Add a step"
      className="shrink-0 border-b border-border bg-surface p-3 md:w-60 md:border-r md:border-b-0 md:p-4"
    >
      <div className="flex gap-4 overflow-x-auto md:flex-col md:gap-5 md:overflow-visible">
        {groups
          .filter((group) =>
            stepChoices.some(
              (choice) =>
                choice.group === group && (choice.kind === 'sms' || canAddKind(choice.kind)),
            ),
          )
          .map((group) => (
            <section key={group} className="shrink-0 md:shrink">
              <h2 className="mb-2 text-xs font-semibold tracking-wide text-text-muted uppercase">
                {group}
              </h2>
              <ul className="flex gap-2 md:flex-col">
                {stepChoices
                  .filter(
                    (choice) =>
                      choice.group === group && (choice.kind === 'sms' || canAddKind(choice.kind)),
                  )
                  .map((choice) => (
                    <PaletteStep
                      key={choice.kind}
                      choice={choice}
                      disabled={disabled || !canAddKind(choice.kind)}
                      onAdd={onAdd}
                    />
                  ))}
              </ul>
            </section>
          ))}
      </div>
      <p className="mt-4 text-sm text-text-muted max-md:hidden">
        Drag a step onto the flow, or click it to add it at the end.
      </p>
    </aside>
  );
}

function PaletteStep({
  choice: { kind, label, icon: Icon },
  disabled,
  onAdd,
}: {
  choice: (typeof stepChoices)[number];
  disabled: boolean;
  onAdd: Props['onAdd'];
}) {
  return (
    <li>
      <button
        type="button"
        draggable={!disabled}
        disabled={disabled}
        onClick={() => onAdd(kind)}
        onDragStart={(event) => {
          if (!disabled) event.dataTransfer.setData(dragType, kind);
        }}
        className={cn(
          'flex h-10 w-full items-center gap-2 rounded-md border border-border bg-surface px-3 whitespace-nowrap shadow-card transition-colors duration-150 ease-out',
          'enabled:hover:border-border-strong enabled:hover:bg-surface-muted disabled:text-text-muted',
          'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus',
        )}
      >
        <Icon size={16} aria-hidden="true" />
        <span className="flex-1 text-left">
          {label}
          {kind === 'sms' && !smsAvailable ? ' · Coming soon' : ''}
        </span>
        <GripVertical size={14} aria-hidden="true" className="text-text-muted max-md:hidden" />
      </button>
    </li>
  );
}
