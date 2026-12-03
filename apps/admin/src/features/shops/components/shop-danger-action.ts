export const shopPauseFeatures = ['ai_replies', 'campaign_sending'] as const;
type ShopPauseFeature = (typeof shopPauseFeatures)[number];

export const shopPauseLabels: Record<ShopPauseFeature, string> = {
  ai_replies: 'AI replies',
  campaign_sending: 'Campaign sending',
};

export type ShopDangerAction =
  | { kind: 'suspension'; action: 'suspend' | 'unsuspend' }
  | { kind: 'pause'; feature: ShopPauseFeature; paused: boolean };

export function describeDangerAction(action: ShopDangerAction) {
  if (action.kind === 'suspension') {
    if (action.action === 'suspend') {
      return {
        label: 'Suspend shop',
        effect: 'Block sending and AI. The owner can still sign in and export data.',
        variant: 'danger',
      } as const;
    }
    return {
      label: 'Unsuspend shop',
      effect: 'Lift the suspension. Existing pauses and subscription limits still apply.',
      variant: 'primary',
    } as const;
  }
  const verb = action.paused ? 'Pause' : 'Resume';
  const feature = shopPauseLabels[action.feature];
  const label = `${verb} ${action.feature === 'ai_replies' ? feature : feature.toLowerCase()}`;
  return {
    label,
    effect: pauseEffect(action.feature, action.paused),
    variant: action.paused ? 'danger' : 'primary',
  } as const;
}

function pauseEffect(feature: ShopPauseFeature, paused: boolean) {
  if (!paused) {
    return 'Lift this shop’s pause. Any platform-wide pause or shop suspension still applies.';
  }
  if (feature === 'ai_replies') {
    return 'Hand new AI replies to people within a minute.';
  }
  return 'Hold queued campaign messages within a minute. They can be sent after the pause is lifted.';
}
