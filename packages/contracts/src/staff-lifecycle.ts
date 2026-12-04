import { z } from 'zod';

import { staffRoles } from './admin';

export const disableStaffAccountSchema = z.strictObject({
  reason: z
    .string()
    .trim()
    .refine((reason) => {
      const length = Array.from(reason).length;
      return length >= 10 && length <= 500 && !reason.includes('\0');
    }, 'Enter a reason between 10 and 500 characters'),
});

export type DisableStaffAccount = z.infer<typeof disableStaffAccountSchema>;

export const changeStaffRoleSchema = disableStaffAccountSchema.extend({
  expectedRole: z.enum(staffRoles),
  role: z.enum(staffRoles),
});
export type ChangeStaffRole = z.infer<typeof changeStaffRoleSchema>;
