import { describe, expect, it } from 'vitest';

import { matchesImageType } from './image-signature';

describe('matchesImageType', () => {
  it('accepts the signature of the type it was declared as', () => {
    expect(matchesImageType(Uint8Array.of(0xff, 0xd8, 0xff, 0xe0), 'image/jpeg')).toBe(true);
    expect(
      matchesImageType(
        Uint8Array.of(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0),
        'image/png',
      ),
    ).toBe(true);
    const webp = new TextEncoder().encode('RIFF\0\0\0\0WEBPVP8 ');
    expect(matchesImageType(webp, 'image/webp')).toBe(true);
  });

  it('refuses a mismatch, a page renamed as a photo and a short file', () => {
    expect(matchesImageType(Uint8Array.of(0xff, 0xd8, 0xff), 'image/png')).toBe(false);
    expect(matchesImageType(new TextEncoder().encode('<html><script>'), 'image/jpeg')).toBe(false);
    expect(matchesImageType(new TextEncoder().encode('RIFF\0\0\0\0WAVE'), 'image/webp')).toBe(
      false,
    );
    expect(matchesImageType(new Uint8Array(), 'image/png')).toBe(false);
    expect(matchesImageType(Uint8Array.of(0xff, 0xd8, 0xff), 'image/gif')).toBe(false);
  });
});
