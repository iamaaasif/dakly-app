import type { AutomationStep } from '@dakly/contracts/automations/graph';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@dakly/ui/select';

import type { EventWaitSource } from '../workflow-checks';
import { Field } from './workflow-panel-field';

type SplitStep = Extract<AutomationStep, { kind: 'condition' }>;
type SplitFieldsProps = {
  step: SplitStep;
  eventSources: EventWaitSource[];
  onChange: (step: SplitStep) => void;
};

export function WorkflowSplitFields({ step, eventSources, onChange }: SplitFieldsProps) {
  const sources = eventSources.filter(({ event }) => event === 'tapped');
  return (
    <>
      {step.paths.map(({ condition, next }, index) => {
        const label = step.paths.length === 1 ? 'Condition' : `Condition ${index + 1}`;
        const tappedKey = condition.kind === 'tapped' ? condition.stepKey : undefined;
        const otherCondition = condition.kind === 'placed_order' ? 'placed_order' : 'existing';
        const value = tappedKey ? `tapped:${tappedKey}` : otherCondition;
        const selectedUnavailable = tappedKey && !sources.some(({ key }) => key === tappedKey);
        function changeCondition(selected: string) {
          const source = sources.find(({ key }) => selected === `tapped:${key}`);
          if (!source && selected !== 'placed_order') return;
          const changed: typeof condition = source
            ? { kind: 'tapped', stepKey: source.key }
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
                    Tracked message unavailable
                  </SelectItem>
                )}
                <SelectItem value="placed_order">Has placed an order</SelectItem>
                {sources.map(({ key, number }) => (
                  <SelectItem key={key} value={`tapped:${key}`}>
                    Tapped the link in step {number}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
        );
      })}
      {sources.length === 0 && (
        <p className="text-sm text-text-muted">
          Turn on link tracking in an earlier chat message to split on a tap.
        </p>
      )}
    </>
  );
}
