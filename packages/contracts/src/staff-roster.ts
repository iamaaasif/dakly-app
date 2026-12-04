import { z } from 'zod';

import type { staffRoles, staffStatuses } from './admin';

export const staffRosterQuerySchema = z.strictObject({
  cursor: z.uuid().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(25),
});

export type StaffRosterQuery = z.infer<typeof staffRosterQuerySchema>;
export type StaffRosterEntry = {
  id: string;
  name: string;
  email: string;
  role: (typeof staffRoles)[number];
  status: (typeof staffStatuses)[number];
  enrolled: boolean;
  lastSignInAt: string | null;
  methods: ('passkey' | 'totp')[];
  activeSessions: number;
};

export type StaffRosterPage = { items: StaffRosterEntry[]; nextCursor: string | null };
