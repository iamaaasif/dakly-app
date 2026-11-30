import { MIN_TEST_QUESTIONS } from '@dakly/contracts/ai-practice';

import { useAgentSettings } from './api/agent-settings';
import { useChatChannels } from './api/chat-channels';
import { useTestQuestions } from './api/test-questions';

// loaded stays false until all three requests answered, so a banner never shows a wrong count.
export function useGoLiveProgress() {
  const settings = useAgentSettings();
  const questions = useTestQuestions();
  const channels = useChatChannels();
  const checks = [
    { label: 'Hand-over rules saved', done: settings.data?.handoverRulesSaved === true },
    {
      label: `${MIN_TEST_QUESTIONS} test questions saved`,
      done: (questions.data?.questions.length ?? 0) >= MIN_TEST_QUESTIONS,
    },
    {
      label: 'A channel is live',
      done: (channels.data?.items ?? []).some(
        (channel) => channel.status !== 'disconnected' && channel.isAiLive,
      ),
    },
  ];
  return {
    checks,
    loaded: Boolean(settings.data && questions.data && channels.data),
    doneCount: checks.filter((check) => check.done).length,
    isLive: checks[2]?.done === true,
  };
}
