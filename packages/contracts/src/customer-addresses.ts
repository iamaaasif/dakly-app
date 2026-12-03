import { z } from 'zod';

import { areaSearchResultSchema } from './delivery';

export const MAX_CONTACT_ADDRESSES = 10;

const addressFields = {
  label: z.string().trim().min(1).max(40),
  addressLine: z.string().trim().min(1).max(500),
  district: z.string().trim().min(1).max(100).nullable(),
  // A thana or area from the courier list.
  bdAreaId: z.int().positive().nullable(),
};

export const createCustomerAddressSchema = z.strictObject({
  ...addressFields,
  isDefault: z.boolean().default(false),
});
export type CreateCustomerAddressInput = z.infer<typeof createCustomerAddressSchema>;
export type CreateCustomerAddressFormValues = z.input<typeof createCustomerAddressSchema>;

export const updateCustomerAddressSchema = z
  // Only true: a customer with addresses always has a default, so it moves, it is never unset.
  .strictObject({ ...addressFields, isDefault: z.literal(true) })
  .partial()
  .refine((input) => Object.keys(input).length > 0, 'Change at least one field');
export type UpdateCustomerAddressInput = z.infer<typeof updateCustomerAddressSchema>;

export const customerAddressSchema = z.strictObject({
  id: z.uuid(),
  ...addressFields,
  isDefault: z.boolean(),
  createdAt: z.iso.datetime(),
  area: areaSearchResultSchema.optional(),
});
export type CustomerAddressResponse = z.infer<typeof customerAddressSchema>;
