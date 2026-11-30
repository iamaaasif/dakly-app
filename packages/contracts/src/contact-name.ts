import { z } from 'zod';

// A name a customer gives about themselves. It is shown to staff and printed on orders, so it may
// not hold a link, an address in angle brackets, an email or digits.
export const ownNameSchema = z
  .string()
  .trim()
  .min(2)
  .max(60)
  .regex(/^[^\p{Nd}<>@/\\{}[\]]+$/u, 'Use letters only');
