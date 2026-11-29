import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import {
  knowledgeFileBytes,
  knowledgeUploadSchema,
  type KnowledgeCsvImportResponse,
  type KnowledgeItemListResponse,
  type KnowledgeItemResponse,
  type PolishedKnowledgeAnswerResponse,
  type SuggestedKnowledgeKeywordsResponse,
  type KnowledgeUploadResponse,
} from '@dakly/contracts/knowledge';

import { aiAgentKeys } from './ai-agent-keys';
import { useStoreRequest } from '@/lib/store-request';

// The table searches, filters and pages in the browser, so it needs every item: follow the
// cursor, 100 at a time, until the list ends (a shop holds at most 500).
export function useKnowledgeItems() {
  const { request, contextTag } = useStoreRequest();
  return useQuery({
    queryKey: aiAgentKeys.knowledge(contextTag),
    enabled: Boolean(contextTag),
    retry: false,
    queryFn: async ({ signal }): Promise<KnowledgeItemListResponse> => {
      const items: KnowledgeItemResponse[] = [];
      let cursor: string | null = null;
      do {
        const page: KnowledgeItemListResponse = await request(
          `/knowledge-items?limit=100${cursor ? `&cursor=${cursor}` : ''}`,
          { signal },
        );
        items.push(...page.items);
        cursor = page.nextCursor;
      } while (cursor);
      return { items, nextCursor: null };
    },
    // Reading a file takes a few seconds; look again only while something is still being read.
    refetchInterval: (query) =>
      query.state.data?.items.some((item) => item.status === 'processing') ? 4000 : false,
  });
}

export function useKnowledgeItem(id: string) {
  const { request, contextTag } = useStoreRequest();
  return useQuery({
    queryKey: [...aiAgentKeys.knowledge(contextTag), id] as const,
    enabled: Boolean(contextTag),
    retry: false,
    queryFn: ({ signal }) => request<KnowledgeItemResponse>(`/knowledge-items/${id}`, { signal }),
  });
}

function useRefreshKnowledge() {
  const { contextTag } = useStoreRequest();
  const client = useQueryClient();
  return () => client.invalidateQueries({ queryKey: aiAgentKeys.knowledge(contextTag) });
}

export type KnowledgeAnswerFields = {
  title?: string;
  question: string;
  answer: string;
  keywords: string[];
};

type StoreRequest = ReturnType<typeof useStoreRequest>['request'];

// An answer saved with no words gets some from its question; a failed suggestion saves none.
export function keywordsOrSuggested(
  request: StoreRequest,
  fields: KnowledgeAnswerFields,
): Promise<string[]> {
  if (fields.keywords.length) return Promise.resolve(fields.keywords);
  return request<SuggestedKnowledgeKeywordsResponse>('/knowledge-items/keywords', {
    method: 'POST',
    body: { question: fields.question, answer: fields.answer },
  }).then(
    (suggested) => suggested.keywords,
    () => [],
  );
}

export function useSaveKnowledgeAnswer() {
  const { request } = useStoreRequest();
  const refresh = useRefreshKnowledge();
  return useMutation({
    mutationFn: async ({ id, ...fields }: KnowledgeAnswerFields & { id: string | null }) => {
      const keywords = await keywordsOrSuggested(request, fields);
      return id
        ? request<KnowledgeItemResponse>(`/knowledge-items/${id}`, {
            method: 'PATCH',
            body: { ...fields, keywords },
          })
        : request<KnowledgeItemResponse>('/knowledge-items', {
            method: 'POST',
            body: { kind: 'policy', ...fields, keywords },
          });
    },
    onSuccess: refresh,
  });
}

export function usePolishKnowledgeAnswer() {
  const { request } = useStoreRequest();
  return useMutation({
    mutationFn: (input: { question: string; answer: string }) =>
      request<PolishedKnowledgeAnswerResponse>('/knowledge-items/polish', {
        method: 'POST',
        body: input.question ? input : { answer: input.answer },
      }),
  });
}

export function useSaveKnowledgeLink() {
  const { request } = useStoreRequest();
  const refresh = useRefreshKnowledge();
  return useMutation({
    mutationFn: (url: string) =>
      request<KnowledgeItemResponse>('/knowledge-items', {
        method: 'POST',
        body: { kind: 'url', url },
      }),
    onSuccess: refresh,
  });
}

export function useDeleteKnowledgeItem() {
  const { request } = useStoreRequest();
  const refresh = useRefreshKnowledge();
  return useMutation({
    mutationFn: (id: string) => request<void>(`/knowledge-items/${id}`, { method: 'DELETE' }),
    onSuccess: refresh,
  });
}

export function useUploadKnowledgeFile() {
  const { request } = useStoreRequest();
  const refresh = useRefreshKnowledge();
  return useMutation({
    gcTime: 0,
    mutationFn: async (file: File) => {
      const parsed = knowledgeUploadSchema.safeParse({
        fileName: file.name,
        contentType: file.type,
        sizeBytes: file.size,
      });
      if (!parsed.success)
        throw new Error(
          `Choose a PDF or text file up to ${knowledgeFileBytes / (1024 * 1024)} MB.`,
        );
      const issued = await request<KnowledgeUploadResponse>('/knowledge-items/uploads', {
        method: 'POST',
        body: parsed.data,
      });
      const uploaded = await fetch(issued.uploadUrl, {
        method: 'PUT',
        body: file,
        credentials: 'omit',
        headers: { 'Content-Type': parsed.data.contentType },
      }).catch(() => undefined);
      if (!uploaded?.ok) throw new Error('The file could not upload. Try again.');
      return request<KnowledgeItemResponse>('/knowledge-items', {
        method: 'POST',
        body: { kind: 'file', fileId: issued.fileId },
      });
    },
    onSuccess: refresh,
  });
}

export function useImportKnowledgeCsv() {
  const { request } = useStoreRequest();
  const refresh = useRefreshKnowledge();
  return useMutation({
    gcTime: 0,
    mutationFn: (csv: string) =>
      request<KnowledgeCsvImportResponse>('/knowledge-items/csv', {
        method: 'POST',
        body: { csv },
      }),
    onSuccess: refresh,
  });
}
