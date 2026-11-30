import { describe, expect, it } from 'vitest';

import { splitKnowledgeText } from './knowledge-chunker';

describe('splitKnowledgeText', () => {
  it('preserves Bangla words and drops blank passages', () => {
    expect(splitKnowledgeText('  ঢাকায় ডেলিভারি ৬০ টাকা।\n')).toEqual(['ঢাকায় ডেলিভারি ৬০ টাকা।']);
    expect(splitKnowledgeText(' \n  ')).toEqual([]);
  });

  it('keeps large inputs bounded without breaking an astral character', () => {
    const text = String.fromCodePoint(0x10437).repeat(3000);
    const passages = splitKnowledgeText(text);
    expect(passages.length).toBeGreaterThan(1);
    expect(passages.every((passage) => Buffer.byteLength(passage) <= 2000)).toBe(true);
    expect(passages.join('')).toBe(text);
  });

  it('packs short sections together, each under its own heading', () => {
    const passages = splitKnowledgeText(
      [
        'Gift wrap',
        'Gift wrap adds 50 taka to an order.',
        'Watch warranty',
        'Watches carry a 6 month warranty.',
      ].join('\n'),
    );
    expect(passages).toEqual([
      'Gift wrap\nGift wrap adds 50 taka to an order.\n\nWatch warranty\nWatches carry a 6 month warranty.',
    ]);
  });

  it('starts a new passage instead of cutting a section that does not fit', () => {
    const filler = 'আমরা সারা দেশে ডেলিভারি দিই।\n'.repeat(25);
    const chart = ['M: bust 36, length 42', 'L: bust 38, length 43', 'XL: bust 40, length 44'];
    const passages = splitKnowledgeText(['Delivery', filler, 'Size chart', ...chart].join('\n'));
    expect(passages).toHaveLength(2);
    expect(passages[1]).toBe(['Size chart', ...chart].join('\n'));
  });

  it('keeps a size chart whole with its heading and the note under it', () => {
    const chart = ['M: bust 36, length 42', 'L: bust 38, length 43', 'XL: bust 40, length 44'];
    const passages = splitKnowledgeText(
      ['Size chart (kurti, inches)', ...chart, 'Take the bigger size if you are between two.'].join(
        '\n',
      ),
    );
    expect(passages).toHaveLength(1);
    expect(passages[0]).toContain('Size chart (kurti, inches)\nM: bust 36');
    expect(passages[0]).toContain('XL: bust 40, length 44');
  });

  it('repeats the heading and the header row when a long table has to be cut', () => {
    const rows = Array.from({ length: 200 }, (_, row) => `| item ${row} | ${row * 10} taka |`);
    const passages = splitKnowledgeText(['Price list', '| item | price |', ...rows].join('\n'));
    expect(passages.length).toBeGreaterThan(1);
    for (const passage of passages) {
      expect(passage.startsWith('Price list\n| item | price |')).toBe(true);
      expect(Buffer.byteLength(passage)).toBeLessThanOrEqual(2000);
    }
    expect(passages.join('\n')).toContain('| item 199 | 1990 taka |');
  });

  it('keeps a question with its answer', () => {
    const passages = splitKnowledgeText(
      [
        'Q: Do you deliver outside Dhaka?',
        'A: Yes, for 130 taka.',
        '',
        'Q: Can I exchange?',
        'A: Once, free.',
      ].join('\n'),
    );
    expect(passages).toHaveLength(1);
    const [only] = passages;
    expect(only).toContain('Q: Do you deliver outside Dhaka?\nA: Yes, for 130 taka.');
  });

  it('keeps headings of a markdown page above the passage', () => {
    const passages = splitKnowledgeText(
      '# Delivery\n## Dhaka\nDelivery is 60 taka.\n## Outside\nDelivery is 130 taka.',
    );
    expect(passages).toEqual([
      'Delivery\nDhaka\nDelivery is 60 taka.\n\nDelivery\nOutside\nDelivery is 130 taka.',
    ]);
  });

  it('does not treat a wrapped line as a heading', () => {
    const text = 'We deliver all over the country and\nit takes three days\nin most cities.';
    expect(splitKnowledgeText(text)).toEqual([text]);
  });

  it('cuts a long section between sentences and repeats its heading', () => {
    const sentence = 'আমরা সারা দেশে ডেলিভারি দিই এবং সময় লাগে তিন দিন। ';
    const passages = splitKnowledgeText(`ডেলিভারি\n${sentence.repeat(80)}`);
    expect(passages.length).toBeGreaterThan(1);
    for (const passage of passages) {
      expect(passage.startsWith('ডেলিভারি\n')).toBe(true);
      expect(Buffer.byteLength(passage)).toBeLessThanOrEqual(2000);
      expect(passage.endsWith('দিন।')).toBe(true);
    }
  });
});
