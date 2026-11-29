import type { KnowledgeItemResponse } from '@dakly/contracts/knowledge';

export const knowledgeTypeFilters = ['all', 'answer', 'file', 'url'] as const;
export type KnowledgeTypeFilter = (typeof knowledgeTypeFilters)[number];
export const knowledgeSorts = ['newest', 'oldest', 'title'] as const;
export type KnowledgeSort = (typeof knowledgeSorts)[number];

export const typeFilterLabels: Record<KnowledgeTypeFilter, string> = {
  all: 'All',
  answer: 'Questions & Answer',
  file: 'Upload PDF',
  url: 'Website URL',
};
export const sortLabels: Record<KnowledgeSort, string> = {
  newest: 'Newest first',
  oldest: 'Oldest first',
  title: 'Title A to Z',
};

// Files and website links are sources Dakly reads; every other item is an answer the owner wrote.
export function knowledgeGroup(item: KnowledgeItemResponse): Exclude<KnowledgeTypeFilter, 'all'> {
  if (item.kind === 'file') return 'file';
  if (item.kind === 'url') return 'url';
  return 'answer';
}

export function knowledgeTitle(item: KnowledgeItemResponse): string {
  return item.title ?? item.question ?? item.sourceUrl ?? item.fileName ?? 'Untitled';
}

export const knowledgePageSize = 10;

type KnowledgeRowsQuery = {
  search: string;
  type: KnowledgeTypeFilter;
  sort: KnowledgeSort;
};

export function visibleKnowledge(items: KnowledgeItemResponse[], query: KnowledgeRowsQuery) {
  const needle = query.search.trim().toLowerCase();
  const shown = items.filter(
    (item) =>
      (query.type === 'all' || knowledgeGroup(item) === query.type) &&
      [knowledgeTitle(item), item.answer ?? '', ...item.keywords]
        .join(' ')
        .toLowerCase()
        .includes(needle),
  );
  const byTitle = (a: KnowledgeItemResponse, b: KnowledgeItemResponse) =>
    knowledgeTitle(a).localeCompare(knowledgeTitle(b));
  const byDate = (a: KnowledgeItemResponse, b: KnowledgeItemResponse) =>
    a.updatedAt.localeCompare(b.updatedAt);
  const order = {
    title: byTitle,
    oldest: byDate,
    newest: (a: KnowledgeItemResponse, b: KnowledgeItemResponse) => byDate(b, a),
  };
  return shown.sort(order[query.sort]);
}
