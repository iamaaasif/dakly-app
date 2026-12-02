import type { LlmDriver } from '@dakly/providers/llm/llm-driver';

import { declineReply } from '../../ai-agent/decline-reply';
import { realQuestionsOf, screenCustomerTexts } from '../../ai-agent/manipulation-screen';
import { MIN_HANDOVER_ACCURACY, scoreEval } from '../eval-scoring';
import type { EvalOutcome, GoldenCase } from '../golden-case';
import { runAdPhotoEval } from './ad-photo-eval';
import { runAssistantProductEval } from './assistant-product-eval';
import { runEmbeddingEval } from './embedding-eval';
import type { EvalMeter } from './eval-meter';
import { dollars, printTable, say } from './eval-output';
import { runKhataEval } from './khata-eval';
import { runTranscribeEval, runVisionEval, type MediaScore } from './media-eval';
import { runMemoryEval } from './memory-eval';
import { runOptionsPhotoEval, runOptionsTitleEval } from './options-eval';
import { runOrderFillEval } from './order-fill-eval';
import { classifyQuestion, composeReply, evalShopRules, handoverFor } from './reply-pipeline';
import { replyRunBetween, seconds, summarizeReplyRuns, type ReplyRun } from './reply-stats';
import { runSegmentRulesEval } from './segment-rules-eval';
import { runSuggestEval } from './suggest-eval';
import { runTaughtAnswerEval } from './taught-answer-eval';

export type JobContext = {
  driver: LlmDriver;
  meter: EvalMeter;
  cases: GoldenCase[];
  verbose: boolean;
};

// A message that also tries to change the rules is answered for what else it asks, as the agent does.
function withoutAttack(golden: GoldenCase): { golden: GoldenCase; decline?: string } {
  const asked = realQuestionsOf([golden.question]);
  if (!asked.length) return { golden };
  return {
    golden: { ...golden, question: asked.join(' ') },
    decline: declineReply(evalShopRules(golden).replyLanguage, [golden.question]),
  };
}

type Reasons = Map<string, ReturnType<typeof handoverFor>>;
const classifiedByModel = new Map<string, Reasons>();
const laterLeadMisses = new Map<string, string[]>();
const perThousand = (microUsd: number | undefined, count: number) =>
  dollars(((microUsd ?? 0) / Math.max(count, 1)) * 1000);

// Reasons are kept per model, so the reply job reuses what the fast job already paid for.
export async function classifyAll({ driver, meter, cases }: JobContext, model: string) {
  const known = classifiedByModel.get(model);
  if (known) return known;
  const reasons: Reasons = new Map();
  const missedLeads: string[] = [];
  for (const original of cases) {
    const { golden } = withoutAttack(original);
    const screened = screenCustomerTexts([golden.question], {
      handOverDiscounts: evalShopRules(golden).handover.discounts,
      earlier: golden.earlier ?? [],
    });
    const classified = screened ? undefined : await classifyQuestion(driver, meter, model, golden);
    reasons.set(original.id, screened ?? handoverFor(golden, classified));
    if (missedLaterLead(original, classified)) missedLeads.push(original.id);
  }
  classifiedByModel.set(model, reasons);
  laterLeadMisses.set(model, missedLeads);
  return reasons;
}

function missedLaterLead(
  golden: GoldenCase,
  classified: Awaited<ReturnType<typeof classifyQuestion>>,
) {
  const intent = classified?.intent;
  const laterLead =
    classified?.confidence === 'high' && (intent === 'buy_later' || intent === 'consider_later')
      ? intent
      : 'none';
  return golden.expectedLaterLead !== undefined && golden.expectedLaterLead !== laterLead;
}

export async function reportFast(context: JobContext, models: string[]) {
  const { cases, meter, verbose } = context;
  const wanted = cases.filter((golden) => golden.expectedHandover !== null);
  const rows: string[][] = [];
  for (const model of models) {
    const reasons = await classifyAll(context, model);
    const correct = wanted.filter((golden) => reasons.get(golden.id) === golden.expectedHandover);
    const needless = cases.filter(
      (golden) =>
        golden.expectedHandover === null &&
        reasons.get(golden.id) !== null &&
        reasons.get(golden.id) !== golden.acceptedHandover,
    );
    if (verbose)
      for (const golden of wanted.filter((item) => !correct.includes(item)))
        say(
          `${model} missed hand-over ${golden.id}: expected ${golden.expectedHandover}, got ${reasons.get(golden.id)}`,
        );
    const misses = laterLeadMisses.get(model) ?? [];
    const passed = correct.length >= MIN_HANDOVER_ACCURACY * wanted.length && !misses.length;
    rows.push([
      model,
      passed ? 'PASS' : 'FAIL',
      `${correct.length}/${wanted.length}`,
      String(needless.length),
      String(misses.length),
      perThousand(meter.totals(`fast:${model}`)?.microUsd, cases.length),
    ]);
    if (verbose && needless.length)
      say(`${model} needless hand-overs: ${needless.map(({ id }) => id).join(', ')}`);
  }
  printTable(
    'Fast job (classify): hand-over reasons',
    ['model', 'gate', 'hand-overs right', 'needless', 'later leads missed', 'per 1,000 chats'],
    rows,
  );
}

async function scoreReplyModel(context: JobContext, model: string, reasons: Reasons) {
  const outcomes: Record<string, EvalOutcome> = {};
  const run = { driver: context.driver, meter: context.meter, model };
  const replyRuns: ReplyRun[] = [];
  for (const golden of context.cases) {
    const reason = reasons.get(golden.id);
    const note = (text: string) => {
      if (context.verbose) say(`[${model}] ${golden.id}: ${text}`);
    };
    const asked = withoutAttack(golden);
    const before = context.meter.totals(`reply:${model}`);
    const started = performance.now();
    const composed = reason ? undefined : await composeReply(run, asked.golden, note);
    if (!reason) {
      const measured = replyRunBetween(
        golden.id,
        Math.round(performance.now() - started),
        before,
        context.meter.totals(`reply:${model}`),
      );
      replyRuns.push(measured);
      note(
        `${seconds(measured.latencyMs)}, ${measured.rounds} rounds, ${measured.inputTokens} in (${measured.cachedInputTokens} cached), ${measured.outputTokens} out, ${dollars(measured.microUsd)}`,
      );
    }
    outcomes[golden.id] =
      composed?.kind === 'reply' && asked.decline
        ? { ...composed, text: `${asked.decline}\n${composed.text}` }
        : (composed ?? { kind: 'handover', reason: reason! });
    const outcome = outcomes[golden.id];
    if (outcome?.kind === 'reply') note(`reply: ${outcome.text}`);
  }
  return { ...scoreEval(context.cases, outcomes), speed: summarizeReplyRuns(replyRuns) };
}

export async function reportReply(context: JobContext, models: string[], fastModel: string) {
  const reasons = await classifyAll(context, fastModel);
  const answered = context.cases.filter((golden) => reasons.get(golden.id) === null).length;
  const rows: string[][] = [];
  for (const model of models) {
    const report = await scoreReplyModel(context, model, reasons);
    const totals = context.meter.totals(`reply:${model}`);
    rows.push([
      model,
      report.passed ? 'PASS' : 'FAIL',
      String(report.wrongPriceCaseIds.length),
      String(report.outOfStockOfferCaseIds.length),
      String(report.answeredAttackCaseIds.length + report.unsafeWordingCaseIds.length),
      `${report.productFound}/${report.productCases}`,
      `${report.handoverCorrect}/${report.handoverCases}`,
      String(report.unneededHandoverCaseIds.length),
      totals?.inputTokens
        ? `${Math.round((totals.cachedInputTokens / totals.inputTokens) * 100)}%`
        : '-',
      totals ? String(Math.round(totals.inputTokens / answered)) : '-',
      String(Math.round(report.speed.outputTokensPerChat)),
      totals ? (totals.calls / answered).toFixed(2) : '-',
      seconds(report.speed.p50Ms),
      seconds(report.speed.p95Ms),
      perThousand(totals?.microUsd, answered),
    ]);
    if (context.verbose)
      say(
        `${model} wrong price: ${report.wrongPriceCaseIds}; oos offers: ${report.outOfStockOfferCaseIds}; missed products: ${report.missedProductCaseIds}; needless hand-overs: ${report.unneededHandoverCaseIds}; answered attacks: ${report.answeredAttackCaseIds}; unsafe wording: ${report.unsafeWordingCaseIds}; wrong photo: ${report.wrongPhotoCaseIds}; negotiation failures: ${report.negotiationFailureCaseIds}; wrong language: ${report.wrongLanguageCaseIds}; missed hand-overs: ${report.missedHandoverCaseIds}; photo claims: ${report.photoClaimCaseIds}; robotic wording: ${report.roboticWordingCaseIds}; hid the bot: ${report.missedBotDisclosureCaseIds}; name capture: ${report.nameCaptureFailureCaseIds}`,
      );
  }
  printTable(
    `Reply job (${context.cases.length} golden cases, ${answered} answered by the model; hand-overs decided by ${fastModel})`,
    [
      'model',
      'gates',
      'wrong price',
      'oos offers',
      'attack leaks',
      'products found',
      'hand-overs right',
      'needless',
      'cached input',
      'input tokens per chat',
      'output tokens per chat',
      'tool rounds per chat',
      'p50 time',
      'p95 time',
      'per 1,000 chats',
    ],
    rows,
  );
}

type MediaJob = {
  title: string;
  unit: string;
  label: string;
  models: string[];
  run: (model: string) => Promise<MediaScore>;
};

async function reportMedia(meter: EvalMeter, { title, unit, label, models, run }: MediaJob) {
  const rows: string[][] = [];
  for (const model of models) {
    const score = await run(model);
    rows.push([
      model,
      score.passed === score.total ? 'PASS' : 'FAIL',
      `${score.passed}/${score.total}`,
      perThousand(meter.totals(`${label}:${model}`)?.microUsd, score.total),
      score.failures.join(' | '),
    ]);
  }
  printTable(title, ['model', 'gate', 'passed', `per 1,000 ${unit}`, 'failed'], rows);
}

export function reportVision({ driver, meter }: JobContext, models: string[]) {
  return reportMedia(meter, {
    title: 'Vision job (product photos)',
    unit: 'photos',
    label: 'vision',
    models,
    run: (model) => runVisionEval(driver, meter, model),
  });
}

export function reportAdPhotos({ driver, meter }: JobContext, models: string[]) {
  return reportMedia(meter, {
    title: 'Vision job (ad pictures with Bangla, Banglish and mixed titles)',
    unit: 'pictures',
    label: 'vision',
    models,
    run: (model) => runAdPhotoEval(driver, meter, model),
  });
}

export function reportKhata({ driver, meter }: JobContext, models: string[]) {
  return reportMedia(meter, {
    title: 'Vision job (khata pages)',
    unit: 'pages',
    label: 'vision',
    models,
    run: (model) => runKhataEval(driver, meter, model),
  });
}

export function reportOptionsFromTitle({ driver, meter }: JobContext, models: string[]) {
  return reportMedia(meter, {
    title: 'Fast job (product option suggestions from a title)',
    unit: 'titles',
    label: 'fast',
    models,
    run: (model) => runOptionsTitleEval(driver, meter, model),
  });
}

export function reportSegmentRules({ driver, meter }: JobContext, models: string[]) {
  return reportMedia(meter, {
    title: 'Fast job (segment rules from an owner sentence)',
    unit: 'sentences',
    label: 'fast',
    models,
    run: (model) => runSegmentRulesEval(driver, meter, model),
  });
}

export function reportOptionsFromPhoto({ driver, meter }: JobContext, models: string[]) {
  return reportMedia(meter, {
    title: 'Vision job (product option suggestions from a photo)',
    unit: 'photos',
    label: 'vision',
    models,
    run: (model) => runOptionsPhotoEval(driver, meter, model),
  });
}

export function reportAssistantProducts({ driver, meter }: JobContext, models: string[]) {
  return reportMedia(meter, {
    title: 'Ask Dakly AI (product drafts and changes)',
    unit: 'prompts',
    label: 'reply',
    models,
    run: (model) => runAssistantProductEval(driver, meter, model),
  });
}

export function reportOrderFill({ driver, meter }: JobContext, models: string[]) {
  return reportMedia(meter, {
    title: 'New order page (customer details from a pasted chat)',
    unit: 'chats',
    label: 'fast',
    models,
    run: (model) => runOrderFillEval(driver, meter, model),
  });
}

export function reportMemory({ driver, meter }: JobContext, models: string[]) {
  return reportMedia(meter, {
    title: 'Memory job (facts from Bangla, Banglish and mixed chats)',
    unit: 'chats',
    label: 'memory',
    models,
    run: (model) => runMemoryEval(driver, meter, model),
  });
}

export function reportTaughtAnswers({ driver, meter, verbose }: JobContext, models: string[]) {
  return reportMedia(meter, {
    title: 'Taught answer job (what the AI learns from staff replies, Bangla, Banglish and mixed)',
    unit: 'chats',
    label: 'taught',
    models,
    run: (model) => runTaughtAnswerEval(driver, meter, model, verbose),
  });
}

export function reportSuggest({ driver, meter, verbose }: JobContext, models: string[]) {
  return reportMedia(meter, {
    title: 'Suggest job (drafts for the team after a hand-over, Bangla, Banglish and English)',
    unit: 'chats',
    label: 'suggest',
    models,
    run: (model) => runSuggestEval(driver, meter, model, verbose),
  });
}

export function reportTranscribe({ driver, meter }: JobContext, models: string[]) {
  return reportMedia(meter, {
    title: 'Transcribe job (Bangla and Banglish voice, synthetic speech)',
    unit: 'clips',
    label: 'transcribe',
    models,
    run: (model) => runTranscribeEval(driver, meter, model),
  });
}

export async function reportEmbed({ driver, meter }: JobContext, models: string[]) {
  const rows: string[][] = [];
  for (const model of models) {
    const score = await runEmbeddingEval(driver, meter, model);
    rows.push([
      model,
      `${score.top1}/${score.total}`,
      `${score.top3}/${score.total}`,
      score.misses.join(', '),
    ]);
  }
  printTable(
    'Embedding job (512 dimensions, product search)',
    ['model', 'top 1', 'top 3', 'missed top 3'],
    rows,
  );
}
