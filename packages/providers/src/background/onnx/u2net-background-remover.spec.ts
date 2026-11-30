import sharp from 'sharp';
import { describe, expect, it } from 'vitest';

import { U2NetBackgroundRemover } from './u2net-background-remover';

const modelPath = process.env.BACKGROUND_REMOVER_MODEL_PATH;

describe('U2NetBackgroundRemover', () => {
  it('returns no mask for bytes that are not an image', async () => {
    const remover = new U2NetBackgroundRemover('/missing/model.onnx');
    await expect(remover.foregroundMask(Uint8Array.of(1, 2, 3))).resolves.toBeUndefined();
  });

  // Runs only where the model file is installed, because it is too large to keep in the repository.
  it.skipIf(!modelPath)('finds a dark product on a white table', async () => {
    const photo = await sharp({
      create: { width: 400, height: 400, channels: 3, background: '#ffffff' },
    })
      .composite([
        {
          input: { create: { width: 180, height: 240, channels: 3, background: '#202020' } },
          left: 110,
          top: 80,
        },
      ])
      .jpeg()
      .toBuffer();

    const mask = await new U2NetBackgroundRemover(modelPath ?? '').foregroundMask(photo);

    expect([mask?.width, mask?.height]).toEqual([400, 400]);
    expect(mask?.alpha[200 * 400 + 200]).toBeGreaterThan(200);
    expect(mask?.alpha[10 * 400 + 10]).toBeLessThan(60);
  });
});
