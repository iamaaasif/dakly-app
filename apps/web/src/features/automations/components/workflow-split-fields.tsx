import type { AutomationStep } from '@dakly/contracts/automations/graph';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@dakly/ui/select';

import type { EventWaitSource } from '../workflow-checks';
import { Field } from './workflow-panel-field';

type SplitStep = Extract<AutomationStep, { kind: 'condition' }>;
type SplitCondition = SplitStep['paths'][number]['condition'];
type SplitFieldsProps = {
  step: SplitStep;
  eventSources: EventWaitSource[];
  onChange: (step: SplitStep) => void;
};

function sourceValue({ event, key }: EventWaitSource) {
  return `${event}:${key}`;
}

export function WorkflowSplitFields({ step, eventSources, onChange }: SplitFieldsProps) {
  const canCheckTap = eventSources.some(({ event }) => event === 'tapped');
  return (
    <>
      {step.paths.map(({ condition, next }, index) => {
        const label = step.paths.length === 1 ? 'Condition' : `Condition ${index + 1}`;
        const messageValue = messageConditionValue(condition);
        const value =
          messageValue ?? (condition.kind === 'placed_order' ? 'placed_order' : 'existing');
        const selectedUnavailable =
          messageValue && !eventSources.some((source) => sourceValue(source) === messageValue);
        function changeCondition(selected: string) {
          const source = eventSources.find((candidate) => selected === sourceValue(candidate));
          if (!source && selected !== 'placed_order') return;
          const changed: typeof condition = source
            ? messageCondition(source)
            : { kind: 'placed_order' };
          const paths = step.paths.map((path, position) =>
            position === index ? { ...path, condition: changed } : path,
          );
          onChange({ ...step, paths });
        }
        return (
          <Field key={`${next}:${index}`} label={label}>
            <Select value={value} onValueChange={changeCondition}>
              <SelectTrigger aria-label={label}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {value === 'existing' && (
                  <SelectItem value="existing">Existing condition</SelectItem>
                )}
                {selectedUnavailable && (
                  <SelectItem value={value} disabled>
                    Earlier message unavailable
                  </SelectItem>
                )}
                <SelectItem value="placed_order">Has placed an order</SelectItem>
                {eventSources.map((source) => (
                  <SelectItem key={sourceValue(source)} value={sourceValue(source)}>
                    {source.event === 'replied'
                      ? `Replied after step ${source.number}`
                      : `Tapped the link in step ${source.number}`}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
        );
      })}
      {!canCheckTap && (
        <p className="text-sm text-text-muted">
          Turn on link tracking in an earlier chat message to split on a tap.
        </p>
      )}
    </>
  );
}

function messageConditionValue(condition: SplitCondition) {
  if (condition.kind === 'tapped' || (condition.kind === 'replied' && !condition.buttonKeys.length))
    return `${condition.kind}:${condition.stepKey}`;
  return undefined;
}

function messageCondition({ event, key }: EventWaitSource): SplitCondition {
  return event === 'replied'
    ? { kind: 'replied', stepKey: key, buttonKeys: [] }
    : { kind: 'tapped', stepKey: key };
}
