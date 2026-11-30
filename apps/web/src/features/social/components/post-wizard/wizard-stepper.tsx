import { cn } from '@dakly/ui/cn';

import { wizardSteps } from './wizard-steps';

export function WizardStepper({ current }: { current: number }) {
  return (
    <ol aria-label="Steps" className="grid grid-cols-4 gap-2 md:gap-2">
      {wizardSteps.map(({ id, label }, index) => (
        <li
          key={id}
          aria-current={index === current ? 'step' : undefined}
          className={cn(
            'min-w-0 border-t-4 pt-2 text-sm font-medium max-md:text-xs',
            index <= current ? 'border-primary text-action' : 'border-border text-text-muted',
          )}
        >
          <span className="block truncate">
            {index + 1}. {label}
          </span>
        </li>
      ))}
    </ol>
  );
}
