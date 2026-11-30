import { z } from 'zod';

import { LlmError } from '../../llm/llm-driver';
import type { ImageDriver, ImageEditRequest, ImageEditResult } from '../image-driver';

const imageEnvelope = z.object({
  data: z.array(z.object({ b64_json: z.string().min(1) })).length(1),
  usage: z
    .object({
      input_tokens: z.int().nonnegative(),
      input_tokens_details: z
        .object({ cached_tokens: z.int().nonnegative().optional() })
        .optional(),
      output_tokens: z.int().nonnegative(),
    })
    .nullish(),
});

const extensions: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

export class OpenAiImageDriver implements ImageDriver {
  constructor(
    private readonly apiKey: string,
    private readonly request: typeof fetch = fetch,
  ) {}

  async edit(request: ImageEditRequest): Promise<ImageEditResult> {
    const body = await this.post(request);
    const parsed = imageEnvelope.safeParse(body);
    const picture = parsed.data?.data[0]?.b64_json;
    if (!parsed.success || !picture) throw new LlmError('LLM_INVALID_RESPONSE');
    return {
      model: request.model,
      image: { contentType: 'image/png', bytes: Uint8Array.from(Buffer.from(picture, 'base64')) },
      usage: measuredUsage(parsed.data.usage),
    };
  }

  private async post(request: ImageEditRequest): Promise<unknown> {
    const form = new FormData();
    form.append('model', request.model);
    form.append('prompt', request.prompt);
    form.append('size', '1024x1024');
    form.append('quality', 'medium');
    form.append('output_format', 'png');
    form.append(
      'image',
      new Blob([request.image.bytes], { type: request.image.contentType }),
      `product.${extensions[request.image.contentType] ?? 'png'}`,
    );
    const deadline = AbortSignal.timeout(request.timeoutMs);
    const signal = request.signal ? AbortSignal.any([request.signal, deadline]) : deadline;
    try {
      const response = await this.request('https://api.openai.com/v1/images/edits', {
        method: 'POST',
        headers: { Authorization: `Bearer ${this.apiKey}` },
        body: form,
        redirect: 'error',
        signal,
      });
      if (!response.ok) {
        void response.body?.cancel().catch(() => undefined);
        throw httpError(response.status);
      }
      return (await response.json()) as unknown;
    } catch (error) {
      throw requestError(error, signal, deadline);
    }
  }
}

function requestError(error: unknown, signal: AbortSignal, deadline: AbortSignal): LlmError {
  if (signal.aborted) {
    const timedOut = deadline.aborted && signal.reason === deadline.reason;
    return new LlmError(timedOut ? 'LLM_TIMEOUT' : 'LLM_ABORTED');
  }
  if (error instanceof LlmError) return error;
  return new LlmError('LLM_REQUEST_FAILED');
}

function httpError(status: number): LlmError {
  if (status === 429) return new LlmError('LLM_RATE_LIMITED');
  if (status >= 500) return new LlmError('LLM_UNAVAILABLE');
  return new LlmError('LLM_REQUEST_FAILED');
}

function measuredUsage(usage: z.infer<typeof imageEnvelope>['usage']): ImageEditResult['usage'] {
  return {
    inputTokens: usage?.input_tokens ?? 0,
    cachedInputTokens: usage?.input_tokens_details?.cached_tokens ?? 0,
    outputTokens: usage?.output_tokens ?? 0,
  };
}
