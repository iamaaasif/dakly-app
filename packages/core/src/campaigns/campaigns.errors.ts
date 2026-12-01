import type { ValidationField } from '@dakly/contracts/errors';

import { AppError, type ErrorCatalog } from '../platform/errors/app-error';

const CAMPAIGN_ERRORS = {
  CAMPAIGN_NOT_FOUND: { status: 404, message: 'Campaign not found' },
  CAMPAIGN_NOT_DRAFT: { status: 409, message: 'This campaign is no longer a draft' },
  CAMPAIGN_TEXT_EMPTY: { status: 409, message: 'Write the message before approving' },
  CAMPAIGN_TEMPLATE_REQUIRED: {
    status: 409,
    message: 'Choose a WhatsApp template before approving',
  },
  CAMPAIGN_TEMPLATE_NOT_SENDABLE: {
    status: 409,
    message: 'This template cannot be sent. Use a marketing template that Meta has approved',
  },
  CAMPAIGN_TEMPLATE_VARIABLES: {
    status: 409,
    message: 'Fill in every variable of the template before approving',
  },
  CAMPAIGN_TEMPLATE_HEADER_UNSUPPORTED: {
    status: 409,
    message: 'Templates with a video or document header cannot be sent yet',
  },
  CAMPAIGN_TEMPLATE_IMAGE_REQUIRED: {
    status: 409,
    message: 'Add the image link for the template header before approving',
  },
  CAMPAIGN_SEND_TIME_PASSED: { status: 409, message: 'The send time has passed; choose a new one' },
  CAMPAIGN_SCHEDULE_TOO_LATE: {
    status: 409,
    message: 'A Messenger campaign can be scheduled up to 23 hours ahead',
  },
  CAMPAIGN_NO_RECIPIENTS: { status: 409, message: 'No one in this audience can get this message' },
  CAMPAIGN_NOT_SCHEDULED: { status: 409, message: 'This campaign is not scheduled' },
  CAMPAIGN_NOT_CANCELLABLE: { status: 409, message: 'This campaign has already finished' },
  CAMPAIGN_CHANGE_TOO_LATE: {
    status: 409,
    message: 'A campaign can be edited until 5 minutes before it sends',
  },
  CAMPAIGN_NOT_FINISHED: {
    status: 409,
    message: 'Wait until this campaign has finished sending',
  },
  CAMPAIGN_RESEND_NEEDS_READS: {
    status: 409,
    message: 'SMS has no read receipts, so there is no one to resend to; send a follow-up instead',
  },
  CAMPAIGN_RESEND_TOO_EARLY: {
    status: 409,
    message: 'People get 48 hours to read a message before you can resend it',
  },
  CAMPAIGN_AUDIENCE_FIXED: {
    status: 409,
    message: 'The people in this campaign come from an earlier campaign and cannot change',
  },
  CAMPAIGN_NOT_SENDING: { status: 409, message: 'This campaign is not sending' },
  CAMPAIGN_APPROVAL_TIME_MISSING: { status: 500, message: 'Campaign approval time is missing' },
  CAMPAIGN_NOT_PAUSED: { status: 409, message: 'This campaign is not paused' },
  CAMPAIGN_PAUSED_BY_SYSTEM: {
    status: 409,
    message: 'This campaign resumes on its own once the reason it paused is fixed',
  },
  CAMPAIGN_CHANGE_NOT_FOR_CHANNEL: {
    status: 400,
    message: 'That change does not fit this campaign’s channel',
  },
  CAMPAIGN_TEST_SMS_ONLY: {
    status: 409,
    message: 'A test message can be sent for SMS campaigns only',
  },
  CAMPAIGN_TEST_PHONE_REQUIRED: {
    status: 409,
    message: 'Verify your phone number to receive a test message',
  },
  CAMPAIGN_TEST_RATE_LIMITED: { status: 429, message: 'Wait before sending another test message' },
  CAMPAIGN_APPROVAL_DENIED: {
    status: 403,
    message: 'Only an owner or admin can approve sends in this shop',
  },
} as const satisfies ErrorCatalog;

export type CampaignErrorCode = keyof typeof CAMPAIGN_ERRORS;

export function campaignError(code: CampaignErrorCode, fields?: ValidationField[]): AppError {
  return new AppError(code, CAMPAIGN_ERRORS[code], fields);
}
