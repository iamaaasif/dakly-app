export const aiAgentKeys = {
  all: ['ai-agent'] as const,
  settings: (tag: string | undefined) => ['ai-agent', tag, 'settings'] as const,
  usage: (tag: string | undefined) => ['ai-agent', tag, 'usage'] as const,
  testQuestions: (tag: string | undefined) => ['ai-agent', tag, 'test-questions'] as const,
  knowledge: (tag: string | undefined) => ['ai-agent', tag, 'knowledge'] as const,
  suggestedAnswers: (tag: string | undefined) => ['ai-agent', tag, 'suggested-answers'] as const,
  unanswered: (tag: string | undefined) => ['ai-agent', tag, 'unanswered'] as const,
  feedback: (tag: string | undefined) => ['ai-agent', tag, 'feedback'] as const,
  knowledgeSummary: (tag: string | undefined) => ['ai-agent', tag, 'knowledge-summary'] as const,
  ads: (tag: string | undefined) => ['ai-agent', tag, 'ads'] as const,
  channels: (tag: string | undefined) => ['ai-agent', tag, 'channels'] as const,
};
