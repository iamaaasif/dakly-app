import { describe, expect, it } from 'vitest';

import { readableOn, readableOnWhite } from './contrast';

describe('contrast', () => {
  it('picks white on dark colours and near black on light ones', () => {
    expect(readableOn('#0049f7')).toBe('#ffffff');
    expect(readableOn('#ffe066')).toBe('#111827');
  });

  it('leaves a dark colour alone and darkens a pale one to read on white', () => {
    expect(readableOnWhite('#0049f7')).toBe('#0049f7');
    const darkened = readableOnWhite('#ffe066');
    expect(darkened).not.toBe('#ffe066');
    expect(readableOn(darkened)).toBe('#ffffff');
  });
});
