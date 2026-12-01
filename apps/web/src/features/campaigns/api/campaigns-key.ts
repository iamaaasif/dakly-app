const root = ['campaigns'] as const;

export const campaignKeys = {
  results: (contextTag: string | undefined, campaignId: string) =>
    [...root, contextTag, 'results', campaignId] as const,
  channelReach: (contextTag: string | undefined) => [...root, contextTag, 'channel-reach'] as const,
  customers: (contextTag: string | undefined, campaignId: string, outcome: string) =>
    [...root, contextTag, 'customers', campaignId, outcome] as const,
  detail: (contextTag: string | undefined, campaignId: string) =>
    [...root, contextTag, 'detail', campaignId] as const,
  estimate: (contextTag: string | undefined, campaignId: string) =>
    [...root, contextTag, 'estimate', campaignId] as const,
  list: (contextTag: string | undefined) => [...root, contextTag, 'list'] as const,
  recommendedTime: (contextTag: string | undefined, channel: string) =>
    [...root, contextTag, 'recommended-time', channel] as const,
  segments: (contextTag: string | undefined) => [...root, contextTag, 'segments'] as const,
  startingText: (contextTag: string | undefined, pieceId: string | undefined) =>
    [...root, contextTag, 'starting-text', pieceId] as const,
  templates: (contextTag: string | undefined) => [...root, contextTag, 'templates'] as const,
  pages: (contextTag: string | undefined) => [...root, contextTag, 'pages'] as const,
};
