import { useRouter } from 'next/navigation';

import { DropdownMenuItem } from '@dakly/ui/dropdown-menu';

import { useReviewList } from '../api/automation-review';

export function WorkflowReviewMenuItem({ id }: { id: string }) {
  const router = useRouter();
  const { data } = useReviewList(id);
  const held = data?.total ?? 0;
  return (
    <DropdownMenuItem onSelect={() => router.push(`/automations/${id}/review`)}>
      {held > 0 ? `Needs review (${held})` : 'Needs review'}
    </DropdownMenuItem>
  );
}
