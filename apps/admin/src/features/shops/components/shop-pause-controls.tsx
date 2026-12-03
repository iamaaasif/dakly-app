import { Badge } from '@dakly/ui/badge';
import { Button } from '@dakly/ui/button';
import { Card } from '@dakly/ui/card';
import { Skeleton } from '@dakly/ui/skeleton';

import {
  describeDangerAction,
  shopPauseFeatures,
  shopPauseLabels,
  type ShopDangerAction,
} from './shop-danger-action';
import { useKillSwitches } from '@/lib/kill-switches';

type ShopPauseControlsProps = {
  storeId: string;
  canChange: boolean;
  onAction: (action: ShopDangerAction) => void;
};

export function ShopPauseControls({ storeId, canChange, onAction }: ShopPauseControlsProps) {
  const switches = useKillSwitches();
  if (switches.isPending) {
    return <Skeleton className="h-36 w-full" role="status" aria-label="Loading shop switches" />;
  }
  if (switches.error) {
    return (
      <Card className="space-y-3">
        <p role="alert" className="text-danger">
          {switches.error.message}
        </p>
        <Button
          variant="secondary"
          loading={switches.isFetching}
          onClick={() => switches.refetch()}
        >
          Retry switches
        </Button>
      </Card>
    );
  }
  return shopPauseFeatures.map((feature) => {
    const rows = switches.data.switches;
    const shopPause = rows.find((row) => row.feature === feature && row.storeId === storeId);
    const platformPause = rows.some((row) => row.feature === feature && row.storeId === null);
    const action = { kind: 'pause', feature, paused: !shopPause } as const;
    const { label, variant } = describeDangerAction(action);
    return (
      <Card key={feature} className="flex flex-wrap items-start justify-between gap-3 p-4">
        <div className="min-w-0 flex-1 basis-56 space-y-2">
          <h3 className="font-semibold">{shopPauseLabels[feature]}</h3>
          <div className="flex flex-wrap gap-2">
            <Badge variant={shopPause ? 'warning' : 'neutral'}>
              {shopPause ? 'Paused for this shop' : 'Shop switch on'}
            </Badge>
            {platformPause ? <Badge variant="warning">Paused for all shops</Badge> : null}
          </div>
          {shopPause ? <p className="text-sm wrap-anywhere">{shopPause.reason}</p> : null}
        </div>
        {canChange ? (
          <Button variant={variant} onClick={() => onAction(action)}>
            {label}
          </Button>
        ) : null}
      </Card>
    );
  });
}
