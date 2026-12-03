import { useMutation } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';

import type {
  CustomerInsightResponse,
  InsightCampaignAudience,
} from '@dakly/contracts/customer-insights';
import { Button } from '@dakly/ui/button';

import { useSessionContext } from '@/lib/session-context';
import { useStoreRequest } from '@/lib/store-request';

const labels: Partial<Record<CustomerInsightResponse['kind'], string>> = {
  due_to_reorder: 'Prepare a reminder',
  places: 'Target the top district',
};

export function InsightCampaignAction({ insight }: { insight: CustomerInsightResponse }) {
  const { request } = useStoreRequest();
  const { data } = useSessionContext();
  const router = useRouter();
  const prepare = useMutation({
    mutationFn: () =>
      request<InsightCampaignAudience>(`/customer-insights/${insight.id}/campaign-audience`, {
        method: 'POST',
      }),
    onSuccess: ({ segmentId }) =>
      router.push(`/campaigns/new?segment=${encodeURIComponent(segmentId)}`),
  });
  const label = labels[insight.kind];
  if (!label || !data?.currentStore?.canEditCampaigns || !data.currentStore.canEditSegments)
    return null;
  return (
    <div className="space-y-1">
      <Button type="button" size="sm" loading={prepare.isPending} onClick={() => prepare.mutate()}>
        {label}
      </Button>
      {prepare.error ? (
        <p className="text-sm text-danger" role="alert">
          {prepare.error.message}
        </p>
      ) : null}
    </div>
  );
}
