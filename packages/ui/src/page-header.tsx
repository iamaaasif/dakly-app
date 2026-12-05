import type { ReactNode, Ref } from 'react';

import { cn } from './cn';

export type PageHeaderProps = {
  title: string;
  description?: ReactNode;
  actions?: ReactNode;
  className?: string;
  titleRef?: Ref<HTMLHeadingElement>;
};

export function PageHeader({ title, description, actions, className, titleRef }: PageHeaderProps) {
  return (
    <header className={cn('flex flex-wrap items-start justify-between gap-3', className)}>
      <div className="min-w-0 space-y-1">
        <h1
          ref={titleRef}
          tabIndex={titleRef ? -1 : undefined}
          className="text-page font-bold tracking-tight text-text focus:outline-none"
        >
          {title}
        </h1>
        {description ? <p className="text-sm text-text-muted">{description}</p> : null}
      </div>
      {actions ? <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div> : null}
    </header>
  );
}
