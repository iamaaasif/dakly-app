import { expect, it } from 'vitest';

import { reportCsv } from './import-report';

it('quotes formula-like values in import reports', () => {
  expect(
    reportCsv([{ rowNumber: 2, field: 'name', message: ' =1+1' }], 0, { name: '@note' }),
  ).toContain(`"2","'@note","' =1+1"`);
});
