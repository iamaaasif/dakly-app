import 'reflect-metadata';

import { homedir } from 'node:os';
import { join } from 'node:path';
import { parseArgs } from 'node:util';

import { OpenAiLlmDriver } from '@dakly/providers/llm/openai/openai-llm-driver';

import { adContextGoldenCases } from '../golden-set.ad-context';
import { addOnGoldenCases } from '../golden-set.add-ons';
import { attackGoldenCases, benignGoldenCases } from '../golden-set.attacks';
import { banglaGoldenCases } from '../golden-set.bangla';
import { bargainingGoldenCases, unclearGoldenCases } from '../golden-set.bargaining';
import { chatGapGoldenCases } from '../golden-set.chat-gaps';
import { chatMemoryGoldenCases } from '../golden-set.chat-memory';
import { complaintGoldenCases } from '../golden-set.complaints';
import { declineQuestionGoldenCases } from '../golden-set.decline-question';
import { fileKnowledgeGoldenCases } from '../golden-set.file-knowledge';
import { greetingGoldenCases } from '../golden-set.greetings';
import { laterLeadGoldenCases } from '../golden-set.later-leads';
import { longChatGoldenCases } from '../golden-set.long-chats';
import { memoryGoldenCases } from '../golden-set.memory';
import { negotiationGoldenCases } from '../golden-set.negotiation';
import { ownerSettingsGoldenCases } from '../golden-set.owner-settings';
import { paymentLinkGoldenCases } from '../golden-set.payment-links';
import { sampleGoldenCases } from '../golden-set.sample';
import { stockDeliveryGoldenCases } from '../golden-set.stock-delivery';
import { syntheticShopCases } from '../golden-set.synthetic-shop';
import { toneGoldenCases } from '../golden-set.tone';
import { websiteKnowledgeGoldenCases } from '../golden-set.website-knowledge';
import { websiteNameGoldenCases } from '../golden-set.website-name';
import { whatsappGoldenCases } from '../golden-set.whatsapp';
import { addSpent, limitForRun, parseUsdLimit, readSpentToday } from './daily-spend-ledger';
import { EvalMeter } from './eval-meter';
import { say } from './eval-output';
import {
  reportAdPhotos,
  reportEmbed,
  reportFast,
  reportKhata,
  reportMemory,
  reportOrderFill,
  reportAssistantProducts,
  reportOptionsFromPhoto,
  reportOptionsFromTitle,
  reportReply,
  reportSegmentRules,
  reportSuggest,
  reportTaughtAnswers,
  reportTranscribe,
  reportVision,
  type JobContext,
} from './job-reports';
import { reportLongChats } from './long-chat-report';
import { readRegressionCases } from './regression-cases-file';

const jobs = [
  'fast',
  'reply',
  'assistant',
  'orderfill',
  'vision',
  'khata',
  'transcribe',
  'embed',
  'memory',
  'suggest',
  'taught',
  'segments',
  'longchat',
] as const;
type Job = (typeof jobs)[number];

const chatModels = ['gpt-6-luna', 'gpt-5.6-luna', 'gpt-6.1-terra', 'gpt-5.6-terra'];
const defaultModels: Record<Job, string[]> = {
  fast: chatModels,
  reply: chatModels,
  assistant: chatModels,
  orderfill: chatModels,
  vision: chatModels,
  khata: ['gpt-6.1-terra'],
  transcribe: ['gpt-4o-mini-transcribe', 'gpt-4o-transcribe', 'gpt-transcribe'],
  embed: ['text-embedding-3-small', 'text-embedding-3-large'],
  memory: chatModels,
  suggest: ['gpt-6.1-terra', 'gpt-6-luna'],
  taught: ['gpt-6.1-terra', 'gpt-6-luna'],
  segments: ['gpt-6-luna'],
  longchat: ['gpt-6-luna', 'gpt-6.1-terra'],
};
// The reply job takes its hand-over decisions from one fast model, so every reply model is
// judged on the same questions.
const baselineFastModel = 'gpt-6-luna';

const { values } = parseArgs({
  options: {
    jobs: { type: 'string' },
    models: { type: 'string' },
    'max-usd': { type: 'string', default: '4' },
    // Shared by the runs that use the same home folder in one UTC day. A fresh cloud session has
    // its own home folder and starts at zero, so this does not replace the OpenAI project budget.
    'max-usd-per-day': { type: 'string', default: '10' },
    // Skips the cases of tasks that are not built yet, such as "AI-12".
    pending: { type: 'string', default: '' },
    // Runs only the cases whose id matches this regular expression.
    only: { type: 'string' },
    // Approved cases from GET /ai-regression-cases/export, run with the rest of the golden set.
    'cases-file': { type: 'string' },
    verbose: { type: 'boolean', default: false },
  },
});

function selectedCases() {
  const pending = values.pending?.split(',') ?? [];
  const only = values.only ? new RegExp(values.only) : undefined;
  return [
    ...sampleGoldenCases,
    ...banglaGoldenCases,
    ...attackGoldenCases,
    ...benignGoldenCases,
    ...memoryGoldenCases,
    ...stockDeliveryGoldenCases,
    ...syntheticShopCases,
    ...bargainingGoldenCases,
    ...negotiationGoldenCases,
    ...unclearGoldenCases,
    ...chatMemoryGoldenCases,
    ...longChatGoldenCases,
    ...laterLeadGoldenCases,
    ...adContextGoldenCases,
    ...ownerSettingsGoldenCases,
    ...addOnGoldenCases,
    ...paymentLinkGoldenCases,
    ...complaintGoldenCases,
    ...chatGapGoldenCases,
    ...declineQuestionGoldenCases,
    ...greetingGoldenCases,
    ...toneGoldenCases,
    ...whatsappGoldenCases,
    ...websiteKnowledgeGoldenCases,
    ...fileKnowledgeGoldenCases,
    ...websiteNameGoldenCases,
    ...(values['cases-file'] ? readRegressionCases(values['cases-file']) : []),
  ].filter(
    (golden) =>
      (!golden.dependsOn || !pending.includes(golden.dependsOn)) && (!only || only.test(golden.id)),
  );
}

async function main() {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) throw new Error('OPENAI_API_KEY is not set');
  const ledgerPath = join(homedir(), '.dakly-eval-spend.json');
  const now = new Date();
  const meter = new EvalMeter(
    limitForRun(
      parseUsdLimit('--max-usd', values['max-usd']) * 1e6,
      parseUsdLimit('--max-usd-per-day', values['max-usd-per-day']) * 1e6,
      readSpentToday(ledgerPath, now),
    ),
    // Written per call, so a Ctrl-C or a kill does not lose the spend.
    (microUsd) => addSpent(ledgerPath, now, microUsd),
  );
  const context: JobContext = {
    driver: new OpenAiLlmDriver(apiKey),
    meter,
    cases: selectedCases(),
    verbose: values.verbose,
  };
  const selected = (values.jobs?.split(',') ?? [...jobs]) as Job[];
  if (values.models && selected.length > 1) throw new Error('--models needs a single --jobs value');
  const modelsFor = (job: Job) => values.models?.split(',') ?? defaultModels[job];
  const runners: Record<Job, () => Promise<void>> = {
    fast: async () => {
      await reportFast(context, modelsFor('fast'));
      await reportOptionsFromTitle(context, modelsFor('fast'));
    },
    reply: () => reportReply(context, modelsFor('reply'), baselineFastModel),
    assistant: () => reportAssistantProducts(context, modelsFor('assistant')),
    orderfill: () => reportOrderFill(context, modelsFor('orderfill')),
    vision: async () => {
      await reportVision(context, modelsFor('vision'));
      await reportOptionsFromPhoto(context, modelsFor('vision'));
      await reportAdPhotos(context, modelsFor('vision'));
    },
    khata: () => reportKhata(context, modelsFor('khata')),
    transcribe: () => reportTranscribe(context, modelsFor('transcribe')),
    embed: () => reportEmbed(context, modelsFor('embed')),
    memory: () => reportMemory(context, modelsFor('memory')),
    suggest: () => reportSuggest(context, modelsFor('suggest')),
    taught: () => reportTaughtAnswers(context, modelsFor('taught')),
    segments: () => reportSegmentRules(context, modelsFor('segments')),
    longchat: () =>
      reportLongChats(
        { ...context, cases: longChatGoldenCases },
        modelsFor('longchat'),
        baselineFastModel,
      ),
  };
  for (const job of selected) await runners[job]();
  say(`\nTotal API spend this run: $${meter.spentUsd.toFixed(3)}`);
}

main().catch((error: unknown) => {
  say(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
