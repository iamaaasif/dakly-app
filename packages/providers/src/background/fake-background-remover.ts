import sharp from 'sharp';

import type { BackgroundRemover, ForegroundMask } from './background-remover';

// Treats whatever differs from the top left corner colour as the product, which is enough for
// a test photo of a product on a plain background.
export class FakeBackgroundRemover implements BackgroundRemover {
  async foregroundMask(image: Uint8Array): Promise<ForegroundMask | undefined> {
    try {
      const { data, info } = await sharp(image)
        .removeAlpha()
        .raw()
        .toBuffer({ resolveWithObject: true });
      const alpha = new Uint8Array(info.width * info.height);
      for (let pixel = 0; pixel < alpha.length; pixel += 1) {
        const distance = [0, 1, 2].reduce(
          (sum, channel) => sum + Math.abs((data[pixel * 3 + channel] ?? 0) - (data[channel] ?? 0)),
          0,
        );
        alpha[pixel] = distance > 40 ? 255 : 0;
      }
      return { width: info.width, height: info.height, alpha };
    } catch {
      return undefined;
    }
  }
}
