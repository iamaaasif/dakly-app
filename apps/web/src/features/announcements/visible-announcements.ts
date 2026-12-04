import type { ShopAnnouncement } from '@dakly/contracts/shop-announcements';

export function visibleAnnouncements(
  items: readonly ShopAnnouncement[],
  dismissed: ReadonlySet<string>,
  now: number,
) {
  const active = items.filter(
    (item) => Date.parse(item.startsAt) <= now && now < Date.parse(item.endsAt),
  );
  return {
    banners: active.filter((item) => item.display === 'banner'),
    modal: active.find((item) => item.display === 'modal' && !dismissed.has(item.id)),
  };
}
