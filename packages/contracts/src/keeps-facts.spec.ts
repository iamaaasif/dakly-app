import { describe, expect, it } from 'vitest';

import { keepsFacts } from './keeps-facts';

describe('keepsFacts', () => {
  it('allows fixing words and writing digits in the other script', () => {
    expect(keepsFacts('ঢাকায় ডেলিভারি ৬০ টাকা', 'ঢাকায় ডেলিভারি চার্জ 60 টাকা।')).toBe(true);
    expect(keepsFacts('dhakay delivery 60 tk', 'Dhakay delivery 60 tk.')).toBe(true);
  });

  it('refuses a number or link the person did not type', () => {
    expect(keepsFacts('delivery 60 tk', 'delivery 60 tk, free above 500')).toBe(false);
    expect(keepsFacts('see our page', 'see https://shop.example')).toBe(false);
  });
});
