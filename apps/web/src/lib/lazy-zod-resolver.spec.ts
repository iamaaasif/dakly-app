import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import { lazyZodResolver } from './lazy-zod-resolver';

const schema = z.object({ search: z.string().trim().min(3) });
const resolve = lazyZodResolver(() => Promise.resolve(schema));
const options = { fields: {}, shouldUseNativeValidation: false };

describe('lazyZodResolver', () => {
  it('returns the parsed values for valid input', async () => {
    const result = await resolve({ search: '  shirt ' }, undefined, options);
    expect(result.values).toEqual({ search: 'shirt' });
    expect(result.errors).toEqual({});
  });

  it('returns an error for the field that fails', async () => {
    const result = await resolve({ search: 'ab' }, undefined, options);
    expect(result.values).toEqual({});
    expect(result.errors.search?.type).toBe('too_small');
  });
});
