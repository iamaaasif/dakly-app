import { afterAll, describe, expect, it } from 'vitest';

import { createDatabase } from '@dakly/db/client';

// One key per word, so a Bangla word and its Banglish spellings land on the same keyword.
describe('knowledge_search_keys', () => {
  const app = createDatabase(process.env.DATABASE_URL!);

  afterAll(async () => {
    await app.pool.end();
  });

  async function keysOf(text: string) {
    const result = await app.pool.query<{ keys: string }>(
      'select knowledge_search_keys($1) as keys',
      [text],
    );
    return result.rows[0]?.keys;
  }

  it.each([
    ['ডেলিভারি চার্জ কত?', 'delivery charge koto?', 'dlbr crj kt'],
    ['ঢাকার বাইরে', 'dhakar baire', 'dkr br'],
    ['ফেরত', 'ferot', 'frt'],
    ['পাইকারি', 'paikari', 'pkr'],
    ['শোরুম', 'showroom', 'srm'],
    ['এক্সচেঞ্জ', 'exchange', 'kscnj'],
    ['অ্যাডভান্স', 'advance', 'dbns'],
  ])('gives %s and %s the keys %s', async (bangla, banglish, keys) => {
    expect(await keysOf(bangla)).toBe(keys);
    expect(await keysOf(banglish)).toBe(keys);
  });

  it('turns Bangla digits into digits and drops one-letter words', async () => {
    expect(await keysOf('১৩০ টাকা e a')).toBe('130 tk');
  });
});
