import type { ImageDriver, ImageRequest, ImageResult } from './image-driver';

// A one pixel PNG, so local runs and tests get a picture the next step can decode.
const onePixelPng = Uint8Array.from(
  Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==',
    'base64',
  ),
);

export class FakeImageDriver implements ImageDriver {
  readonly requests: ImageRequest[] = [];

  constructor(private readonly results: (ImageResult | Error)[] = []) {}

  async generate(request: ImageRequest): Promise<ImageResult> {
    this.requests.push(request);
    const next = this.results.shift();
    if (next instanceof Error) throw next;
    return (
      next ?? {
        model: request.model,
        image: { contentType: 'image/png', bytes: onePixelPng },
        usage: { inputTokens: 0, cachedInputTokens: 0, outputTokens: 0 },
      }
    );
  }
}
