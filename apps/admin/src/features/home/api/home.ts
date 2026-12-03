import { useQuery } from '@tanstack/react-query';

import type { AdminHomeResponse } from '@dakly/contracts/admin-home';

import { adminApi } from '@/lib/api-client';

export const useAdminHome = (staffId: string) =>
  useQuery({
    queryKey: ['admin-home', staffId],
    queryFn: () => adminApi<AdminHomeResponse>('home'),
    retry: false,
  });
