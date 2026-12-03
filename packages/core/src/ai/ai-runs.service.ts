import { AsyncLocalStorage } from 'node:async_hooks';

import { Inject, Injectable } from '@nestjs/common';
import type { ZodType } from 'zod';

import type { ImageDriver, ImageRequest, ImageResult } from '@dakly/providers/image/image-driver';
import {
  LlmError,
  type LlmDriver,
  type LlmEmbedding,
  type LlmEmbeddingRequest,
  type LlmErrorCode,
  type LlmRequest,
  type LlmResult,
  type LlmTranscriptionRequest,
} from '@dakly/providers/llm/llm-driver';

import { AiRateService } from '../ai-rate/ai-rate.service';
import { Clock } from '../platform/clock';
import { AiGate } from './ai-gate';
import { AiRunsRepository, type AiRun } from './ai-runs.repository';
import { IMAGE_DRIVER, LLM_DRIVER, type AiConfig } from './ai.config';
import { aiError } from './ai.errors';

type Attempt<T> = Omit<LlmRequest, 'output'> & { output: ZodType<T> };
type ToolCalls = Extract<LlmResult, { kind: 'tool_calls' }>['toolCalls'];
type AttemptFailureCode = LlmErrorCode | 'AI_OUTPUT_MISMATCH';
type AttemptResult<T> =
  | { kind: 'output'; output: T }
  | { kind: 'tool_calls'; toolCalls: ToolCalls }
  | { kind: 'failure'; code: AttemptFailureCode };
export type AiAttempt<T> = AttemptResult<T> & { aiRunId: string };

const providerFailures = new Set<LlmErrorCode>([
  'LLM_TIMEOUT',
  'LLM_RATE_LIMITED',
  'LLM_UNAVAILABLE',
  'LLM_REQUEST_FAILED',
  'LLM_INVALID_RESPONSE',
]);

const emptyUsage = { inputTokens: 0, cachedInputTokens: 0, outputTokens: 0 };
type Price = AiConfig['prices'][string];
type RunContext = Pick<
  AiRun,
  'tier' | 'purpose' | 'promptVersion' | 'subjectType' | 'subjectId'
> & { price?: Price };

@Injectable()
export class AiRunsService {
  private readonly evalLimit = new AsyncLocalStorage<{
    storeId: string;
    microUsd: number;
    reached: boolean;
  }>();

  constructor(
    @Inject(LLM_DRIVER) private readonly driver: LlmDriver,
    @Inject(AiRunsRepository) private readonly repository: AiRunsRepository,
    @Inject(Clock) private readonly clock: Clock,
    @Inject(AiGate) private readonly gate: AiGate,
    @Inject(AiRateService) private readonly rate: AiRateService,
    @Inject(IMAGE_DRIVER) private readonly imageDriver: ImageDriver,
  ) {}

  withDailyEvalLimit<T>(storeId: string, microUsd: number, work: () => Promise<T>) {
    const limit = { storeId, microUsd, reached: false };
    return this.evalLimit.run(limit, async () => {
      await this.checkEvalSpend(storeId);
      const result = await work();
      if (limit.reached) throw aiError('AI_EVAL_SPEND_LIMIT');
      return result;
    });
  }

  private async checkEvalSpend(storeId: string) {
    const limit = this.evalLimit.getStore();
    if (limit?.storeId !== storeId) return;
    const midnight = new Date(this.clock.now());
    midnight.setUTCHours(0, 0, 0, 0);
    if ((await this.repository.spentSince(storeId, midnight)) < limit.microUsd) return;
    limit.reached = true;
    throw aiError('AI_EVAL_SPEND_LIMIT');
  }

  countTokens(model: string, text: string) {
    return this.driver.countTokens(model, text);
  }

  async hasCompletedContentRun(storeId: string, id: string): Promise<boolean> {
    const run = await this.repository.find(storeId, id);
    return run?.purpose === 'content' && run.outcome === 'completed';
  }

  // A run is saved as completed when the model answers; later checks can change what came of it.
  setOutcome(storeId: string, id: string, outcome: AiRun['outcome'], errorCode?: string) {
    return this.repository.setOutcome(storeId, id, outcome, errorCode);
  }

  async attempt<T>(
    storeId: string,
    request: Attempt<T>,
    context: RunContext,
    isRetry = false,
  ): Promise<AiAttempt<T>> {
    await this.checkEvalSpend(storeId);
    const startedAt = this.clock.now();
    const { result, usage, model } = await this.callModel(request, isRetry);
    const aiRunId = await this.record(storeId, context, {
      model,
      startedAt,
      usage,
      code: result.kind === 'failure' ? result.code : undefined,
      // A run that asked for tools is one tool round; the outcome report counts these.
      toolCalls:
        result.kind === 'tool_calls' ? result.toolCalls.map(({ name }) => name) : undefined,
    });
    return { ...result, aiRunId };
  }

  async embed(
    storeId: string,
    request: LlmEmbeddingRequest,
    price: Price | undefined,
  ): Promise<LlmEmbedding> {
    await this.checkEvalSpend(storeId);
    const startedAt = this.clock.now();
    const context: RunContext = {
      tier: 'embed',
      purpose: 'embedding',
      promptVersion: 'embedding.v1',
      price,
    };
    let result: LlmEmbedding;
    try {
      result = await this.driver.embed(request);
    } catch (error) {
      if (!(error instanceof LlmError)) throw error;
      if (providerFailures.has(error.code)) await this.gate.recordFailure();
      await this.record(storeId, context, {
        model: request.model,
        startedAt,
        usage: error.usage ?? emptyUsage,
        code: error.code,
      });
      throw error;
    }
    await this.record(storeId, context, { ...result, startedAt });
    return result;
  }

  // An unreadable audio file is not an error here; the caller gets the code and decides.
  async transcribe(
    storeId: string,
    request: LlmTranscriptionRequest,
    price: Price | undefined,
  ): Promise<{ kind: 'output'; text: string } | { kind: 'failure'; code: LlmErrorCode }> {
    await this.checkEvalSpend(storeId);
    const startedAt = this.clock.now();
    const context: RunContext = {
      tier: 'transcribe',
      purpose: 'transcribe',
      promptVersion: 'transcribe.v1',
      price,
    };
    try {
      const result = await this.driver.transcribe(request);
      await this.record(storeId, context, { ...result, startedAt });
      return { kind: 'output', text: result.text };
    } catch (error) {
      if (!(error instanceof LlmError)) throw error;
      if (providerFailures.has(error.code)) await this.gate.recordFailure();
      await this.record(storeId, context, {
        model: request.model,
        startedAt,
        usage: error.usage ?? emptyUsage,
        code: error.code,
      });
      return { kind: 'failure', code: error.code };
    }
  }

  // A refused or failed picture is not an error here; the caller gets the code and decides.
  async generateImage(
    storeId: string,
    request: ImageRequest,
    context: { promptVersion: string; price: Price | undefined },
  ): Promise<
    | { kind: 'output'; image: ImageResult['image']; aiRunId: string }
    | { kind: 'failure'; code: LlmErrorCode }
  > {
    await this.checkEvalSpend(storeId);
    const startedAt = this.clock.now();
    const runContext: RunContext = { tier: 'image', purpose: 'generate_image', ...context };
    try {
      const result = await this.imageDriver.generate(request);
      const aiRunId = await this.record(storeId, runContext, { ...result, startedAt });
      return { kind: 'output', image: result.image, aiRunId };
    } catch (error) {
      if (!(error instanceof LlmError)) throw error;
      if (providerFailures.has(error.code)) await this.gate.recordFailure();
      await this.record(storeId, runContext, {
        model: request.model,
        startedAt,
        usage: error.usage ?? emptyUsage,
        code: error.code,
      });
      return { kind: 'failure', code: error.code };
    }
  }

  private async record(
    storeId: string,
    { price, ...context }: RunContext,
    {
      model,
      startedAt,
      usage,
      code,
      toolCalls,
    }: {
      model: string;
      startedAt: Date;
      usage: LlmResult['usage'];
      code?: AttemptFailureCode;
      toolCalls?: string[];
    },
  ): Promise<string> {
    const costMicroUsd = cost(usage, price);
    return this.repository.insert(storeId, {
      ...context,
      model,
      createdAt: startedAt,
      latencyMs: Math.max(0, this.clock.now().getTime() - startedAt.getTime()),
      ...usage,
      costMicroUsd,
      costPoisha: await this.rate.toPoisha(costMicroUsd),
      toolCalls,
      outcome: code ? failureOutcome(code) : 'completed',
      errorCode: code ?? null,
    });
  }

  // A quick retry of one request is not another sign of an outage, so only the first try counts
  // towards pausing the AI for every store.
  private async callModel<T>(
    request: Attempt<T>,
    isRetry: boolean,
  ): Promise<{
    result: AttemptResult<T>;
    usage: LlmResult['usage'];
    model: string;
  }> {
    let model: LlmResult;
    try {
      model = await this.driver.respond(request);
    } catch (error) {
      if (!(error instanceof LlmError)) throw error;
      if (providerFailures.has(error.code) && !isRetry) await this.gate.recordFailure();
      return {
        result: { kind: 'failure', code: error.code },
        usage: error.usage ?? emptyUsage,
        model: request.model,
      };
    }
    if (model.kind === 'tool_calls') {
      return {
        result: { kind: 'tool_calls', toolCalls: model.toolCalls },
        usage: model.usage,
        model: model.model,
      };
    }
    const parsed = await request.output.safeParseAsync(model.output);
    const result: AttemptResult<T> = parsed.success
      ? { kind: 'output', output: parsed.data }
      : { kind: 'failure', code: 'AI_OUTPUT_MISMATCH' };
    return { result, usage: model.usage, model: model.model };
  }
}

function failureOutcome(code: AttemptFailureCode): AiRun['outcome'] {
  if (code === 'LLM_TIMEOUT') return 'timeout';
  if (code === 'AI_OUTPUT_MISMATCH') return 'failed_check';
  return 'failed';
}

function cost(usage: LlmResult['usage'], price: Price | undefined): number {
  if (!price) return 0;
  const uncached = usage.inputTokens - usage.cachedInputTokens;
  const total =
    BigInt(uncached) * BigInt(price.input) +
    BigInt(usage.cachedInputTokens) * BigInt(price.cachedInput) +
    BigInt(usage.outputTokens) * BigInt(price.output);
  return Number((total + 500_000n) / 1_000_000n);
}
