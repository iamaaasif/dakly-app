import { describe, expect, it } from 'vitest';

import { parseWhatsAppTemplateEvents } from './whatsapp-template-events';

function delivery(field: string, value: Record<string, unknown>) {
  return {
    object: 'whatsapp_business_account',
    entry: [{ id: '9001', changes: [{ field, value }] }],
  };
}

describe('parseWhatsAppTemplateEvents', () => {
  it('reads a rejection with its reason', () => {
    expect(
      parseWhatsAppTemplateEvents(
        delivery('message_template_status_update', {
          event: 'REJECTED',
          message_template_id: 55,
          reason: 'INVALID_FORMAT',
        }),
      ),
    ).toEqual([
      {
        accountExternalId: '9001',
        externalTemplateId: '55',
        status: 'rejected',
        rejectionReason: 'INVALID_FORMAT',
      },
    ]);
  });

  it('reads an approval without a reason', () => {
    expect(
      parseWhatsAppTemplateEvents(
        delivery('message_template_status_update', {
          event: 'APPROVED',
          message_template_id: '55',
          reason: 'NONE',
        }),
      ),
    ).toMatchObject([{ status: 'approved', rejectionReason: null }]);
  });

  it('reads a new quality rating', () => {
    expect(
      parseWhatsAppTemplateEvents(
        delivery('message_template_quality_update', {
          new_quality_score: 'RED',
          message_template_id: '55',
        }),
      ),
    ).toEqual([{ accountExternalId: '9001', externalTemplateId: '55', qualityRating: 'red' }]);
  });

  it('ignores other fields and unknown events', () => {
    expect(parseWhatsAppTemplateEvents(delivery('messages', {}))).toEqual([]);
    expect(
      parseWhatsAppTemplateEvents(
        delivery('message_template_status_update', { event: 'WHATEVER', message_template_id: '1' }),
      ),
    ).toEqual([]);
  });
});
