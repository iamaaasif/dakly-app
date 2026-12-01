import { describe, expect, it } from 'vitest';

import { refuseWriteAfterData } from './assistant-write-gate';

describe('refuseWriteAfterData', () => {
  it('lets a draft or change come first, from the owner’s own message', () => {
    expect(refuseWriteAfterData({ name: 'change_products' }, [])).toBeUndefined();
    expect(
      refuseWriteAfterData({ name: 'draft_product' }, [{ tool: 'draft_product' }]),
    ).toBeUndefined();
  });

  it('refuses a change after a report result, which may hold text someone else wrote', () => {
    expect(
      refuseWriteAfterData({ name: 'change_products' }, [{ tool: 'get_customers' }]),
    ).toMatchObject({
      error: 'WRITE_AFTER_DATA',
    });
    expect(
      refuseWriteAfterData({ name: 'draft_product' }, [{ tool: 'get_top_products' }]),
    ).toMatchObject({
      error: 'WRITE_AFTER_DATA',
    });
  });

  it('never refuses a report tool', () => {
    expect(
      refuseWriteAfterData({ name: 'get_sales' }, [{ tool: 'get_customers' }]),
    ).toBeUndefined();
  });
});
