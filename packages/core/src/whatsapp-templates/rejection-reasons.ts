// Meta's rejection codes, in words a shop owner can act on.
const reasons: Record<string, string> = {
  INVALID_FORMAT:
    'Meta could not read the message layout. Check that variables are numbered in order and that the message does not start or end with one.',
  ABUSIVE_CONTENT:
    'Meta thinks the wording may be abusive or threatening. Change the wording and send it again.',
  TAG_CONTENT_MISMATCH:
    'The message does not fit its category. Offers and ads belong in Marketing, not Utility.',
  SCAM: 'Meta flagged the message as a possible scam. Remove requests for money or personal details.',
};

const unknownReason =
  'Meta did not approve this message and gave no clear reason. Rewrite it and send it again.';

export function plainRejectionReason(code: string | null): string {
  return (code && reasons[code]) || unknownReason;
}
