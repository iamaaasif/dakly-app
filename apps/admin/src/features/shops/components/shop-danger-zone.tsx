import { useState } from 'react';

import type { AdminShopDetail } from '@dakly/contracts/admin-shops';
import { Button } from '@dakly/ui/button';
import { Card } from '@dakly/ui/card';

import type { ShopDangerZoneAccess } from '../shop-danger-zone-access';
import { ConfirmShopDangerAction } from './confirm-shop-danger-action';
import { describeDangerAction, type ShopDangerAction } from './shop-danger-action';
import { ShopPauseControls } from './shop-pause-controls';

type ShopDangerZoneProps = {
  shop: AdminShopDetail;
  access: ShopDangerZoneAccess;
};

export function ShopDangerZone({ shop, access }: ShopDangerZoneProps) {
  const [action, setAction] = useState<ShopDangerAction | null>(null);
  const suspension = {
    kind: 'suspension',
    action: shop.status === 'suspended' ? 'unsuspend' : 'suspend',
  } as const;
  const { label, variant } = describeDangerAction(suspension);
  return (
    <div className="space-y-3">
      <h2 className="text-lg font-semibold">Danger zone</h2>
      <Card className="flex flex-wrap items-start justify-between gap-3 p-4">
        <div className="min-w-0 flex-1 basis-56 space-y-1">
          <h3 className="font-semibold">Shop suspension</h3>
          <p className="text-sm text-text-muted">{suspensionText(shop.status)}</p>
        </div>
        {access.suspend && shop.status !== 'closing' ? (
          <Button variant={variant} onClick={() => setAction(suspension)}>
            {label}
          </Button>
        ) : null}
      </Card>
      {access.viewSwitches ? (
        <ShopPauseControls
          storeId={shop.storeId}
          canChange={access.changeSwitches}
          onAction={setAction}
        />
      ) : null}
      {action ? (
        <ConfirmShopDangerAction
          storeId={shop.storeId}
          shopName={shop.name}
          action={action}
          onClose={() => setAction(null)}
        />
      ) : null}
    </div>
  );
}

function suspensionText(status: AdminShopDetail['status']) {
  if (status === 'suspended')
    return 'Lifting a suspension restores access subject to existing pauses and plan limits.';
  if (status === 'closing') return 'This shop is on its closure schedule.';
  return 'Suspension stops sending and AI while keeping shop data available for export.';
}
