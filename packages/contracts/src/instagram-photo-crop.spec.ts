import { describe, expect, it } from 'vitest';

import { instagramPhotoCrop } from './instagram-photo-crop';

describe('Instagram feed photo crop', () => {
  it('keeps the largest supported crop and centres it by default', () => {
    expect(instagramPhotoCrop(1280, 650)).toEqual({
      left: 19,
      top: 0,
      width: 1241,
      height: 650,
    });
  });

  it('moves the crop along the overflowing side', () => {
    expect(instagramPhotoCrop(800, 1200, 100)).toEqual({
      left: 0,
      top: 200,
      width: 800,
      height: 1000,
    });
  });

  it('leaves allowed aspect ratios alone', () => {
    expect(instagramPhotoCrop(1080, 1350)).toBeNull();
    expect(instagramPhotoCrop(1080, 1080)).toBeNull();
  });
});
