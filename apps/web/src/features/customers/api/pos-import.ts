import { useMutation } from '@tanstack/react-query';

import type { ImportResponse } from '@dakly/contracts/contacts';
import type { PosImportPreview, StartPosImportInput } from '@dakly/contracts/pos-imports';

import { useStoreRequest } from '@/lib/store-request';

export function usePosImport(importId: string) {
  const { request } = useStoreRequest();
  const preview = useMutation({
    mutationFn: (body: StartPosImportInput) =>
      request<PosImportPreview>(`/pos-imports/${importId}/preview`, { method: 'POST', body }),
  });
  const start = useMutation({
    mutationFn: (body: StartPosImportInput) =>
      request<ImportResponse>(`/pos-imports/${importId}/start`, { method: 'POST', body }),
  });
  return { preview, start };
}
