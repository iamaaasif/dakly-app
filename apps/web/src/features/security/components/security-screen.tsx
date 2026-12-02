'use client';
import Link from 'next/link';

import { cn } from '@dakly/ui/cn';

import { SecurityContent } from './security-content';
import { SettingsWorkspace } from '@/components/settings-workspace';

const sections = [
  ['profile', 'My profile'],
  ['devices', 'Devices'],
  ['two-step', 'Two-step verification'],
  ['history', 'Security history'],
] as const;

export function SecurityScreen({ tab, before }: { tab: string; before?: string }) {
  return (
    <SettingsWorkspace active={tab === 'profile' ? 'profile' : 'security'}>
      {tab !== 'profile' ? (
        <nav
          aria-label="Security sections"
          className="flex flex-wrap gap-x-4 border-b border-border"
        >
          {sections
            .filter(([value]) => value !== 'profile')
            .map(([value, label]) => (
              <Link
                key={value}
                href={`/security?tab=${value}`}
                aria-current={value === tab ? 'page' : undefined}
                className={cn(
                  '-mb-px inline-flex min-h-11 items-center border-b-2 px-1 text-sm font-medium',
                  value === tab
                    ? 'border-action font-semibold text-text'
                    : 'border-transparent text-text-muted hover:text-text',
                )}
              >
                {label}
              </Link>
            ))}
        </nav>
      ) : null}
      <SecurityContent tab={tab} before={before} />
    </SettingsWorkspace>
  );
}
