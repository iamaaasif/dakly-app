import { expect, it } from 'vitest';

import { csvCell } from './csv-cell';

it('escapes formula prefixes after a byte-order mark or Unicode space', () => {
  for (const text of ['\uFEFF=1+1', '\u2003@SUM(1)', '\t+1']) {
    expect(csvCell(text)).toBe(`"'${text}"`);
  }
});
