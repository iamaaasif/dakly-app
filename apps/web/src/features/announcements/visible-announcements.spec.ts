import { describe, expect, it } from 'vitest';

import type { ShopAnnouncement } from '@dakly/contracts/shop-announcements';

import { visibleAnnouncements } from './visible-announcements';

const copy = { title: 'Maintenance', body: 'The dashboard will be unavailable.' };
function notice(id: string, display: ShopAnnouncement['display']): ShopAnnouncement {
  return {
    id,
    display,
    kind: 'announcement',
    english: copy,
    bangla: copy,
    startsAt: '2030-01-01T00:00:00Z',
    endsAt: '2030-01-01T01:00:00Z',
  };
}

describe('shop announcements', () => {
  it('keeps banners visible and presents one undismissed modal at a time', () => {
    const banner = notice('banner', 'banner');
    const first = notice('first', 'modal');
    const second = notice('second', 'modal');
    expect(
      visibleAnnouncements(
        [banner, first, second],
        new Set(['first']),
        Date.parse(banner.startsAt),
      ),
    ).toEqual({ banners: [banner], modal: second });
  });

  it('drops cached announcements when their window ends', () => {
    const expired = notice('expired', 'banner');
    expect(visibleAnnouncements([expired], new Set(), Date.parse(expired.endsAt))).toEqual({
      banners: [],
      modal: undefined,
    });
  });
});
