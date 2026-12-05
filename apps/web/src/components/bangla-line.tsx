import type { ReactNode } from 'react';

export function BanglaLine({ children }: { children: ReactNode }) {
  return (
    <span lang="bn" className="mt-1 block">
      {children}
    </span>
  );
}
