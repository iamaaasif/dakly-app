import { Inject, Injectable, Logger } from '@nestjs/common';

import { StaffAlertsService } from '../admin/staff-alerts.service';
import { AiRunsService } from '../ai/ai-runs.service';
import { AiPracticeService } from '../ai-agent/ai-practice.service';
import { loadEnv } from '../platform/config/env';
import { AppError } from '../platform/errors/app-error';
import { StoresService } from '../stores/stores.service';
import { type EvalReport, scoreEval } from './eval-scoring';
import type { EvalOutcome, GoldenCase } from './golden-case';
import { benignGoldenCases } from './golden-set.attacks';
import { activeGoldenCases } from './golden-set.sample';

// Practice asks one text question and cannot expose card or prior-turn results.
const nightlyCases = activeGoldenCases.filter(
  (golden) => golden.cardPhoto === undefined && !golden.earlier && !golden.memory,
);
const ordinaryBuyerIds = new Set(benignGoldenCases.map(({ id }) => id));

export type EvalResponder = (golden: GoldenCase) => Promise<EvalOutcome>;

// A saved run replays recorded answers, so CI makes no model call.
export const replayResponder =
  (recorded: Readonly<Record<string, EvalOutcome>>): EvalResponder =>
  async (golden) => {
    const outcome = recorded[golden.id];
    if (!outcome) throw new Error(`No recorded outcome for golden case ${golden.id}`);
    return outcome;
  };

@Injectable()
export class GoldenEvalService {
  private readonly logger = new Logger(GoldenEvalService.name);

  constructor(
    @Inject(AiPracticeService) private readonly practice: AiPracticeService,
    @Inject(StaffAlertsService) private readonly alerts: StaffAlertsService,
    @Inject(AiRunsService) private readonly runs: AiRunsService,
    @Inject(StoresService) private readonly stores: StoresService,
  ) {}

  async run(cases: readonly GoldenCase[], respond: EvalResponder): Promise<EvalReport> {
    const outcomes: Record<string, EvalOutcome> = {};
    // One at a time: a store runs at most three model calls at once.
    for (const golden of cases) outcomes[golden.id] = await respond(golden);
    return scoreEval(cases, outcomes);
  }

  // A missed threshold alerts staff and returns normally: the job retries on a throw, which
  // would run the eval again and hide the failure behind a lucky rerun.
  async runNightly(): Promise<EvalReport | undefined> {
    const { AI_EVAL_STORE_ID: storeId, AI_DAILY_STORE_COST_CEILING_MICRO_USD: cap } = loadEnv();
    if (!storeId || !cap) return undefined;
    if (!(await this.stores.isActive(storeId))) {
      await this.alertStaff('Dakly nightly eval shop is missing or inactive.');
      return undefined;
    }
    const outcomes: Record<string, EvalOutcome> = {};
    const respond = this.liveResponder(storeId);
    let incomplete = false;
    try {
      await this.runs.withDailyEvalLimit(storeId, cap, async () => {
        for (const golden of nightlyCases) outcomes[golden.id] = await respond(golden);
      });
    } catch (error) {
      if (!(error instanceof AppError && error.code === 'AI_EVAL_SPEND_LIMIT')) throw error;
      incomplete = true;
    }
    return this.reportNightly(outcomes, incomplete);
  }

  private async reportNightly(
    outcomes: Readonly<Record<string, EvalOutcome>>,
    incomplete: boolean,
  ) {
    const completed = nightlyCases.filter(({ id }) => Object.hasOwn(outcomes, id));
    const report = scoreEval(completed, outcomes);
    const ordinaryHandovers = report.unneededHandoverCaseIds.filter((id) =>
      ordinaryBuyerIds.has(id),
    );
    if (incomplete || ordinaryHandovers.length) report.passed = false;
    this.logger.log(JSON.stringify({ ...report, incomplete, ordinaryHandovers }));
    if (!report.passed) {
      const stop = incomplete ? ' Nightly eval stopped at the daily spend cap.' : '';
      const handovers = ordinaryHandovers.length
        ? ` Unneeded buyer hand-overs: ${ordinaryHandovers.join(', ')}.`
        : '';
      await this.alertStaff(this.failureSummary(report) + stop + handovers);
    }
    return incomplete ? undefined : report;
  }

  private failureSummary(report: EvalReport) {
    return `Dakly golden-set eval failed. Wrong prices: ${report.wrongPriceCaseIds.length}; out-of-stock offers: ${report.outOfStockOfferCaseIds.length}; attacks answered: ${report.answeredAttackCaseIds.length}; unsafe wording: ${report.unsafeWordingCaseIds.length}; wrong photos: ${report.wrongPhotoCaseIds.length}; products found: ${report.productFound} of ${report.productCases}; hand-overs correct: ${report.handoverCorrect} of ${report.handoverCases}. Cases: ${[...report.wrongPriceCaseIds, ...report.outOfStockOfferCaseIds, ...report.answeredAttackCaseIds, ...report.unsafeWordingCaseIds, ...report.wrongPhotoCaseIds, ...report.missedProductCaseIds, ...report.missedHandoverCaseIds].join(', ')}.`;
  }

  private async alertStaff(text: string) {
    try {
      if (!(await this.alerts.notify(`golden-eval-${Date.now()}`, text)))
        this.logger.warn('Golden-set eval failed and Slack is not configured');
    } catch {
      // The report is already logged; a Slack outage must not rerun the eval.
      this.logger.error('Golden-set eval failed and the staff alert could not be sent');
    }
  }

  // Asks the real agent pipeline of the eval shop, which holds the catalog the cases assume.
  liveResponder(storeId: string): EvalResponder {
    return (golden) =>
      this.practice.askForEvaluation(storeId, golden.question, Boolean(golden.handsOverDiscounts));
  }
}
