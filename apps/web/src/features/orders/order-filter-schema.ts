import { z } from 'zod';

import { orderListQuerySchema } from '@dakly/contracts/orders';

export const filterFormSchema = orderListQuerySchema.safeExtend({ onlyCancelled: z.boolean() });
