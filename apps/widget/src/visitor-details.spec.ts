import { describe, expect, it, vi } from 'vitest';

import { installCommands, parseVisitorDetails } from './visitor-details';

describe('parseVisitorDetails', () => {
  it('keeps trimmed text fields and drops the rest without losing the good ones', () => {
    expect(
      parseVisitorDetails({ name: '  Rahim Uddin ', email: 'bad', phone: 1712, extra: 'x' }),
    ).toEqual({ name: 'Rahim Uddin' });
    expect(parseVisitorDetails({ email: 'rahim@example.com', phone: '01712345678' })).toEqual({
      email: 'rahim@example.com',
      phone: '01712345678',
    });
  });

  it('gives nothing for an empty, oversized or non-object value', () => {
    for (const value of [undefined, null, 'Rahim', [], {}, { name: ' ' }, { name: 'x'.repeat(61) }])
      expect(parseVisitorDetails(value)).toBeUndefined();
  });
});

describe('installCommands', () => {
  it('runs identify lines pushed before and after the widget loaded, and ignores others', () => {
    const identify = vi.fn();
    const target: { dakly?: unknown[] } = {
      dakly: [['identify', { name: 'Before' }], ['unknown', {}], 'junk'],
    };
    installCommands(target, identify);
    target.dakly!.push(['identify', { name: 'After', email: 'a@example.com' }]);
    target.dakly!.push(['identify', { name: '' }]);
    expect(identify.mock.calls).toEqual([
      [{ name: 'Before' }],
      [{ name: 'After', email: 'a@example.com' }],
    ]);
  });

  it('creates the queue when the page did not', () => {
    const identify = vi.fn();
    const target: { dakly?: unknown[] } = {};
    installCommands(target, identify);
    target.dakly!.push(['identify', { phone: '01712345678' }]);
    expect(identify).toHaveBeenCalledWith({ phone: '01712345678' });
  });
});
