import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import {
  templateHeaderImageSchema,
  type FixWhatsAppTemplateInput,
  type SubmitWhatsAppTemplateInput,
  type TemplateHeaderImageUploadResponse,
  type WhatsAppTemplate,
} from '@dakly/contracts/whatsapp-templates';

import { useStoreRequest } from '@/lib/store-request';

type TemplateList = { items: WhatsAppTemplate[] };

const templateKeys = {
  all: ['whatsapp-templates'] as const,
  list: (tag: string | undefined) => ['whatsapp-templates', tag] as const,
};

// The status filter is applied on the screen, so one list serves every tab and its counts.
export function useWhatsAppTemplates() {
  const { request, contextTag } = useStoreRequest();
  return useQuery({
    queryKey: templateKeys.list(contextTag),
    enabled: Boolean(contextTag),
    queryFn: ({ signal }) => request<TemplateList>('/whatsapp-templates', { signal }),
  });
}

function useTemplateMutation<Input>(
  send: (request: ReturnType<typeof useStoreRequest>['request'], input: Input) => Promise<unknown>,
) {
  const { request } = useStoreRequest();
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: Input) => send(request, input),
    onSuccess: () => client.invalidateQueries({ queryKey: templateKeys.all }),
  });
}

export function useSyncWhatsAppTemplates() {
  return useTemplateMutation<void>((request) =>
    request<TemplateList>('/whatsapp-templates/sync', { method: 'POST', body: {} }),
  );
}

export function useSubmitWhatsAppTemplate() {
  return useTemplateMutation<SubmitWhatsAppTemplateInput>((request, body) =>
    request<WhatsAppTemplate>('/whatsapp-templates', { method: 'POST', body }),
  );
}

export function useFixWhatsAppTemplate(id: string) {
  return useTemplateMutation<FixWhatsAppTemplateInput>((request, body) =>
    request<WhatsAppTemplate>(`/whatsapp-templates/${id}`, { method: 'PUT', body }),
  );
}

// The picture goes straight to storage; the submit then names it so the API can pass it to Meta.
export function useUploadTemplateHeaderImage() {
  const { request } = useStoreRequest();
  return useMutation({
    gcTime: 0,
    mutationFn: async (
      file: File,
    ): Promise<NonNullable<SubmitWhatsAppTemplateInput['headerImage']>> => {
      const parsed = templateHeaderImageSchema.safeParse({
        contentType: file.type,
        sizeBytes: file.size,
      });
      if (!parsed.success) throw new Error('Choose a JPEG or PNG picture up to 5 MB.');
      const issued = await request<TemplateHeaderImageUploadResponse>(
        '/whatsapp-templates/header-image/upload-url',
        { method: 'POST', body: parsed.data },
      );
      const uploaded = await fetch(issued.uploadUrl, {
        method: 'PUT',
        body: file,
        credentials: 'omit',
        headers: { 'Content-Type': parsed.data.contentType },
      }).catch(() => undefined);
      if (!uploaded?.ok) throw new Error('The picture could not upload. Try again.');
      return { ...parsed.data, fileId: issued.fileId };
    },
  });
}
