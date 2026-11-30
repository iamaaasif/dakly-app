import sharp from 'sharp';

import type { ImageDriver, ImageRequest, ImageResult } from './image-driver';

export class FakeImageDriver implements ImageDriver {
  constructor(private readonly results: (ImageResult | Error)[] = []) {}

  async generate(request: ImageRequest): Promise<ImageResult> {
    const next = this.results.shift();
    if (next instanceof Error) throw next;
    // A plain one pixel picture, so local runs and tests get something the next step can decode.
    const pixel = sharp({ create: { width: 1, height: 1, channels: 3, background: '#808080' } });
    return (
      next ?? {
        model: request.model,
        image: { contentType: 'image/png', bytes: new Uint8Array(await pixel.png().toBuffer()) },
        usage: { inputTokens: 0, cachedInputTokens: 0, outputTokens: 0 },
      }
    );
  }
}
