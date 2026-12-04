import type { Announcement } from './admin-announcements';

export type ShopAnnouncement = Pick<
  Announcement,
  'id' | 'kind' | 'display' | 'bangla' | 'english' | 'startsAt' | 'endsAt'
>;

export type ShopAnnouncements = { items: ShopAnnouncement[] };
