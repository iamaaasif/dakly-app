import type { Metadata } from 'next';

import { DataDeletionInstructions } from '@/features/legal/components/data-deletion-instructions';

export const metadata: Metadata = { title: 'Delete your data - Dakly' };

export default function Page() {
  return <DataDeletionInstructions />;
}
