import { AppError, type ErrorCatalog } from '../platform/errors/app-error';

const CUSTOMER_PROFILE_ERRORS = {
  // Only a delete between the contact check and the read leaves nothing to show.
  CUSTOMER_PROFILE_NOT_FOUND: { status: 404, message: 'Customer not found' },
  CUSTOMER_ADDRESS_NOT_FOUND: { status: 404, message: 'Address not found' },
  CUSTOMER_ADDRESS_LIMIT: { status: 409, message: 'A customer can have at most 10 addresses' },
  CUSTOMER_ADDRESS_MERGE_LIMIT: {
    status: 409,
    message:
      'These customers have more than 10 saved addresses together. Remove some addresses before merging.',
  },
  CUSTOMER_ADDRESS_AREA_UNKNOWN: { status: 400, message: 'Choose a thana or area from the list' },
} as const satisfies ErrorCatalog;

export function customerProfileError(code: keyof typeof CUSTOMER_PROFILE_ERRORS): AppError {
  return new AppError(code, CUSTOMER_PROFILE_ERRORS[code]);
}
