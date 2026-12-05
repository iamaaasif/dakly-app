import { Plus } from 'lucide-react';
import Link from 'next/link';

import { buttonVariants } from '@dakly/ui/button';

import { knowledgeNewHref } from '../agent-tabs';

export function AddKnowledgeLink() {
  return (
    <Link href={knowledgeNewHref} className={buttonVariants()}>
      <Plus aria-hidden="true" size={16} strokeWidth={1.75} />
      Add Knowledge
    </Link>
  );
}
