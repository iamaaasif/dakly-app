import { describe, expect, it } from 'vitest';

import { LlmError } from '../../llm/llm-driver';
import { OpenAiImageDriver } from './openai-image-driver';

const request = {
  model: 'test-image-model',
  prompt: 'Warm studio background',
  timeoutMs: 1000,
};

describe('OpenAiImageDriver', () => {
  it('sends the prompt and returns the picture with its measured tokens', async () => {
    const driver = new OpenAiImageDriver('test-key', async (url, options) => {
      expect(url).toBe('https://api.openai.com/v1/images/generations');
      expect(JSON.parse(String(options?.body))).toMatchObject({
        model: 'test-image-model',
        prompt: 'Warm studio background',
        size: '1024x1024',
      });
      return Response.json({
        data: [{ b64_json: Buffer.from('png-bytes').toString('base64') }],
        usage: {
          input_tokens: 300,
          input_tokens_details: { cached_tokens: 20 },
          output_tokens: 1056,
        },
      });
    });
    const result = await driver.generate(request);
    expect(Buffer.from(result.image.bytes).toString()).toBe('png-bytes');
    expect(result.usage).toEqual({ inputTokens: 300, cachedInputTokens: 20, outputTokens: 1056 });
  });

  it('reads the usage the API really sends, which has no cached count', async () => {
    const driver = new OpenAiImageDriver('test-key', async () =>
      Response.json({
        data: [{ b64_json: Buffer.from('x').toString('base64') }],
        usage: {
          input_tokens: 356,
          input_tokens_details: { image_tokens: 300, text_tokens: 56 },
          output_tokens: 1312,
        },
      }),
    );
    expect((await driver.generate(request)).usage).toEqual({
      inputTokens: 356,
      cachedInputTokens: 0,
      outputTokens: 1312,
    });
  });

  it.each([
    [429, 'LLM_RATE_LIMITED'],
    [503, 'LLM_UNAVAILABLE'],
    [400, 'LLM_REQUEST_FAILED'],
  ])('reports a %s answer as %s', async (status, code) => {
    const driver = new OpenAiImageDriver('test-key', async () => new Response('{}', { status }));
    await expect(driver.generate(request)).rejects.toMatchObject({ code });
  });

  it('refuses an answer with no picture', async () => {
    const driver = new OpenAiImageDriver('test-key', async () => Response.json({ data: [] }));
    await expect(driver.generate(request)).rejects.toBeInstanceOf(LlmError);
  });
});
