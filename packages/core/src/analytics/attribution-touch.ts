import type { attributionSourceTypes } from '@dakly/contracts/orders';

import { DAY_MS } from '../platform/time';

export const POST_ATTRIBUTION_WINDOW_DAYS = 7;

export type AttributionTouch = {
  id: string;
  sourceType: (typeof attributionSourceTypes)[number];
  sourceId: string;
  channel: string;
  eligibleAt: Date;
};

export function selectAttributionTouch(
  touches: readonly AttributionTouch[],
  orderAt: Date,
  windowDays: 1 | 3 | 7,
): AttributionTouch | undefined {
  const end = orderAt.getTime();
  return touches
    .filter(({ eligibleAt, sourceType }) => {
      const days = sourceType === 'post' ? POST_ATTRIBUTION_WINDOW_DAYS : windowDays;
      return eligibleAt.getTime() >= end - days * DAY_MS && eligibleAt.getTime() <= end;
    })
    .sort(
      (left, right) =>
        right.eligibleAt.getTime() - left.eligibleAt.getTime() || right.id.localeCompare(left.id),
    )[0];
}
