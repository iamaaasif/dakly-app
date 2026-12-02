import { describe, expect, it } from 'vitest';

import { completeDataRequestSchema, createDataRequestSchema } from './data-requests';

describe('data request contracts', () => {
  it('needs a customer for a customer deletion and nothing extra for a store request', () => {
    expect(createDataRequestSchema.safeParse({ kind: 'contact_delete' }).success).toBe(false);
    expect(createDataRequestSchema.safeParse({ kind: 'store_export' }).success).toBe(true);
    expect(
      createDataRequestSchema.safeParse({ kind: 'store_export', contactId: crypto.randomUUID() })
        .success,
    ).toBe(false);
  });

  it('completes only with evidence, proof, a reason and the confirmation', () => {
    const input = {
      identityEvidence: 'Matched the trade licence',
      completionProof: 'Owner confirmed by phone',
      reason: 'Checked the owner first',
      confirmed: true,
    };
    expect(completeDataRequestSchema.safeParse(input).success).toBe(true);
    expect(completeDataRequestSchema.safeParse({ ...input, confirmed: false }).success).toBe(false);
    expect(completeDataRequestSchema.safeParse({ ...input, completionProof: 'ok' }).success).toBe(
      false,
    );
  });
});
